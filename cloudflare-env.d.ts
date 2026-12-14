type AwardsEnv = Partial<import("./lib/payments").PaymentEnv> & import("./lib/config").SiteSettings;
declare namespace Cloudflare {
  interface Env extends AwardsEnv {
    BUCKET?: R2Bucket;
  }
}
