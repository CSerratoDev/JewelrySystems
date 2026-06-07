import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { StripeService } from '../stripe/stripe.service';
import { StripeWebhookProcessor } from './stripe-webhook.processor';
import { RawBody } from '../../common/decorators/raw-body.decorator';

// All supported events — anything not listed is ignored silently
const HANDLED_EVENTS = new Set<Stripe.Event.Type>([
  'payment_intent.succeeded',
  'payment_intent.payment_failed',
  'charge.refunded',
]);

@Controller('webhooks')
export class StripeWebhookController {
  private readonly logger = new Logger(StripeWebhookController.name);
  private readonly webhookSecret: string;

  constructor(
    private readonly stripeService: StripeService,
    private readonly processor: StripeWebhookProcessor,
    private readonly config: ConfigService,
  ) {
    this.webhookSecret = this.config.get<string>('STRIPE_WEBHOOK_SECRET');
  }

  @Post('stripe')
  @HttpCode(HttpStatus.OK)  // must always return 200, even for ignored events
  async handleStripeWebhook(
    @RawBody() rawBody: Buffer,
    @Headers('stripe-signature') signature: string,
  ): Promise<{ received: boolean }> {
    // ── STEP 1: Verify Stripe signature ──────────────────────────────────
    // This is the security gate. Any request that isn't genuinely from
    // Stripe will fail here with a 400 — before any DB interaction.
    let event: Stripe.Event;

    try {
      event = this.stripeService.constructWebhookEvent(
        rawBody,
        signature,
        this.webhookSecret,
      );
    } catch (err) {
      this.logger.error(`Webhook signature verification failed: ${err.message}`);
      // Return 400 — Stripe will NOT retry signature failures
      // (retries are reserved for 5xx server errors)
      throw new BadRequestException(`Webhook signature invalid: ${err.message}`);
    }

    this.logger.log(`Received Stripe event: ${event.type} [${event.id}]`);

    // ── STEP 2: Route to processor ────────────────────────────────────────
    if (!HANDLED_EVENTS.has(event.type)) {
      // Acknowledge silently — Stripe expects 200 for unhandled events too
      this.logger.debug(`Unhandled event type "${event.type}" — acknowledged.`);
      return { received: true };
    }

    // ── STEP 3: Process (errors here return 500 → Stripe retries) ─────────
    try {
      await this.routeEvent(event);
    } catch (err) {
      // Log the error but let NestJS return 500 naturally
      // Stripe will retry with exponential backoff (up to 3 days)
      this.logger.error(
        `Processing failed for event ${event.id}: ${err.message}`,
        err.stack,
      );
      throw err;  // intentional re-throw — triggers Stripe retry
    }

    return { received: true };
  }

  private async routeEvent(event: Stripe.Event): Promise<void> {
    switch (event.type) {
      case 'payment_intent.succeeded':
        await this.processor.handlePaymentSucceeded(
          event.data.object as Stripe.PaymentIntent,
        );
        break;

      case 'payment_intent.payment_failed':
        await this.processor.handlePaymentFailed(
          event.data.object as Stripe.PaymentIntent,
        );
        break;

      case 'charge.refunded':
        await this.processor.handleChargeRefunded(
          event.data.object as Stripe.Charge,
        );
        break;
    }
  }
}