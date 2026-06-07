import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';

@Injectable()
export class StripeService {
  private readonly client: Stripe;

  constructor(private config: ConfigService) {
    this.client = new Stripe(this.config.get<string>('STRIPE_SECRET_KEY'), {
      apiVersion: '2024-04-10',
      typescript: true,
    });
  }

  constructWebhookEvent(
    payload: Buffer,
    signature: string,
    secret: string,
  ): Stripe.Event {
    return this.client.webhooks.constructEvet(payload, signature, secret);
  }

  async createPaymentIntent(params: {
    amountInCents: number;  // Stripe always works in smallest currency unit
    currency: string;
    orderId: string;
    customerEmail: string;
  }): Promise<Stripe.PaymentIntent> {
    return this.client.paymentIntents.create({
      amount:   params.amountInCents,
      currency: params.currency,
      receipt_email: params.customerEmail,
      metadata: {
        orderId: params.orderId,  // critical: ties Stripe event back to our order
      },
      // Prevents duplicate PaymentIntents for the same order
      // if the client calls /initiate twice accidentally
      idempotency_key: `order-${params.orderId}`,
    });
  }

  async cancelPaymentIntent(paymentIntentId: string): Promise<void> {
    await this.client.paymentIntents.cancel(paymentIntentId);
  }
}