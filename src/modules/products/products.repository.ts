import { Injectable } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { Product } from './entities/product.entity';

@Injectable()
export class ProductsRepository extends Repository<Product> {
  constructor(private dataSource: DataSource) {
    // Passes the entity + manager to the parent TypeORM Repository
    super(Product, dataSource.createEntityManager());
  }

  // Catalog query — used by Next.js getStaticProps / ISR
  // Joins variants and images in a single round-trip
  async findPublishedWithVariants(): Promise<Product[]> {
    return this.createQueryBuilder('product')
      .where('product.isPublished = :published', { published: true })
      .leftJoinAndSelect('product.variants', 'variant')
      .leftJoinAndSelect('variant.inventory', 'inventory')
      .leftJoinAndSelect('product.images', 'image')
      .orderBy('image.sortOrder', 'ASC')
      .getMany();
  }

  // Single product page — slug-based lookup for SSG
  async findBySlugWithVariants(slug: string): Promise<Product | null> {
    return this.createQueryBuilder('product')
      .where('product.slug = :slug', { slug })
      .andWhere('product.isPublished = :published', { published: true })
      .leftJoinAndSelect('product.variants', 'variant')
      .leftJoinAndSelect('variant.inventory', 'inventory')
      .leftJoinAndSelect('product.images', 'image')
      .orderBy('image.sortOrder', 'ASC')
      .getOne();
  }

  // For Next.js getStaticPaths — only needs slugs, no joins
  async findAllPublishedSlugs(): Promise<{ slug: string }[]> {
    return this.createQueryBuilder('product')
      .select('product.slug')
      .where('product.isPublished = :published', { published: true })
      .getMany();
  }
}