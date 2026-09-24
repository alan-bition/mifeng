-- Keep historical digests; new WeChat-only accounts do not collect phone numbers.
ALTER TABLE "User" ALTER COLUMN "phoneDigest" DROP NOT NULL;
