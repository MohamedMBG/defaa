import { createHash, randomUUID } from "node:crypto";

import { buildStorageConfig, validateRuntimeEnv, type StorageConfig } from "@dossier-calm/config";
import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { Injectable, Logger } from "@nestjs/common";

/** Injection token so tests can substitute a config without touching process.env. */
export const STORAGE_CONFIG = Symbol("STORAGE_CONFIG");

export function provideStorageConfig(): StorageConfig {
  return buildStorageConfig(validateRuntimeEnv());
}

export interface StoredObject {
  storageKey: string;
  sizeBytes: number;
  checksumSha256: string;
}

/**
 * Object storage for الوثائق, over any S3-compatible endpoint (MinIO locally).
 *
 * Two rules this class exists to enforce:
 *
 * 1. **The caller never names the object.** `storageKey` is built here from the
 *    cabinet and dossier ids plus a fresh UUID, so an uploader cannot traverse
 *    into another tenant's prefix or overwrite an existing filing by supplying
 *    a crafted filename. The original name is display metadata on the row, not
 *    a path.
 * 2. **Bytes are checksummed on the way in.** The digest is stored beside the
 *    row, so a later read can prove the object was not swapped underneath it.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private client: S3Client | null = null;
  private bucketReady: Promise<void> | null = null;

  constructor(private readonly config: StorageConfig) {}

  get enabled(): boolean {
    return this.config.enabled;
  }

  /**
   * Uploads bytes under a server-assigned key and returns what the row must
   * record. The key encodes the tenant so a bucket listing stays readable by a
   * human during an incident, but it is never parsed back — the database row is
   * the only authority on which dossier an object belongs to.
   */
  async put(
    cabinetId: string,
    dossierId: string,
    contentType: string,
    bytes: Buffer,
  ): Promise<StoredObject> {
    const config = this.requireEnabled();
    const storageKey = `cabinets/${cabinetId}/dossiers/${dossierId}/${randomUUID()}`;
    const checksumSha256 = createHash("sha256").update(bytes).digest("hex");

    await this.ensureBucket();
    await this.s3().send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: storageKey,
        Body: bytes,
        ContentType: contentType,
        /**
         * The digest is metadata, not a security control — the bucket is
         * trusted infrastructure. It exists so an operator comparing an object
         * against a row does not have to download and hash by hand.
         */
        Metadata: { "sha256-hex": checksumSha256 },
      }),
    );

    return { storageKey, sizeBytes: bytes.byteLength, checksumSha256 };
  }

  /** Reads an object back into memory. Uploads are capped, so streaming buys nothing here. */
  async get(storageKey: string): Promise<Buffer> {
    const config = this.requireEnabled();
    const response = await this.s3().send(
      new GetObjectCommand({ Bucket: config.bucket, Key: storageKey }),
    );
    if (!response.Body) throw new Error(`Object ${storageKey} returned no body.`);
    return Buffer.from(await response.Body.transformToByteArray());
  }

  /**
   * Creates the bucket on first use. A developer who has just run
   * `pnpm infra:up` has an empty MinIO, and failing the first upload with a
   * storage error would read as a bug in the application rather than as
   * missing setup. Memoised, so concurrent uploads do not race.
   */
  private ensureBucket(): Promise<void> {
    this.bucketReady ??= this.createBucketIfMissing();
    return this.bucketReady;
  }

  private async createBucketIfMissing(): Promise<void> {
    const config = this.requireEnabled();
    try {
      await this.s3().send(new HeadBucketCommand({ Bucket: config.bucket }));
      return;
    } catch {
      // Falls through to creation. A HEAD failure is either "absent" or a
      // permissions problem, and the create below reports the latter properly.
    }
    try {
      await this.s3().send(new CreateBucketCommand({ Bucket: config.bucket }));
      this.logger.log(`Created object storage bucket ${config.bucket}.`);
    } catch (error) {
      // Another process may have won the race; re-check before giving up.
      await this.s3()
        .send(new HeadBucketCommand({ Bucket: config.bucket }))
        .catch(() => {
          throw error;
        });
    }
  }

  private s3(): S3Client {
    const config = this.requireEnabled();
    this.client ??= new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
    return this.client;
  }

  private requireEnabled(): Extract<StorageConfig, { enabled: true }> {
    if (!this.config.enabled) {
      throw new Error(
        "Object storage is not configured. Set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.",
      );
    }
    return this.config;
  }
}
