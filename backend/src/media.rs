use std::{path::PathBuf, sync::Arc};

use anyhow::Result;
use bytes::Bytes;
use object_store::{
    Attribute, Attributes, ObjectStore, PutOptions, aws::AmazonS3Builder, local::LocalFileSystem,
    path::Path,
};

use crate::config::Config;

/// Product images: Cloudflare R2 when configured, the ./media folder otherwise.
pub struct Media {
    store: Arc<dyn ObjectStore>,
    local: bool,
    pub base_url: String,
}

impl Media {
    pub fn new(cfg: &Config) -> Result<Self> {
        if let Some(r2) = &cfg.r2 {
            let store = AmazonS3Builder::new()
                .with_endpoint(format!("https://{}.r2.cloudflarestorage.com", r2.account_id))
                .with_region("auto")
                .with_bucket_name(&r2.bucket)
                .with_access_key_id(&r2.key_id)
                .with_secret_access_key(&r2.secret)
                .build()?;
            return Ok(Self {
                store: Arc::new(store),
                local: false,
                base_url: format!("{}/", r2.public_url),
            });
        }
        let dir = PathBuf::from("media");
        std::fs::create_dir_all(&dir)?;
        Ok(Self {
            store: Arc::new(LocalFileSystem::new_with_prefix(dir)?),
            local: true,
            base_url: "/media/".into(),
        })
    }

    pub async fn put(&self, key: &str, body: Bytes, content_type: &'static str) -> Result<()> {
        let mut opts = PutOptions::default();
        if !self.local {
            // Keys are never reused, so browsers and the CDN can keep them forever.
            opts.attributes = Attributes::from_iter([
                (Attribute::ContentType, content_type),
                (Attribute::CacheControl, "public, max-age=31536000, immutable"),
            ]);
        }
        self.store.put_opts(&Path::from(key), body.into(), opts).await?;
        Ok(())
    }

    /// Serves files in local development; with R2 the CDN does this.
    pub async fn get(&self, key: &str) -> Option<Bytes> {
        if !self.local {
            return None;
        }
        self.store.get(&Path::parse(key).ok()?).await.ok()?.bytes().await.ok()
    }
}

/// Decides the type from the file's own bytes, not from what the browser claims.
pub fn sniff(b: &[u8]) -> Option<(&'static str, &'static str)> {
    if b.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some(("jpg", "image/jpeg"))
    } else if b.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some(("png", "image/png"))
    } else if b.len() > 12 && &b[..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        Some(("webp", "image/webp"))
    } else {
        None
    }
}
