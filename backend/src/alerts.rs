//! Emails errors to ALERT_EMAIL, at most one email every 10 minutes.

use std::{fmt, sync::Arc, time::Duration};

use tokio::sync::mpsc::{Receiver, Sender};
use tracing::{Event, Level, field::Field};
use tracing_subscriber::{Layer, layer::Context};

use crate::{App, notify};

pub struct AlertLayer(pub Sender<String>);

impl<S: tracing::Subscriber> Layer<S> for AlertLayer {
    fn on_event(&self, event: &Event<'_>, _: Context<'_, S>) {
        if *event.metadata().level() != Level::ERROR {
            return;
        }
        let mut text = Text(format!("{}: ", event.metadata().target()));
        event.record(&mut text);
        // When the queue is full there is already plenty to report.
        let _ = self.0.try_send(text.0);
    }
}

struct Text(String);

impl tracing::field::Visit for Text {
    fn record_debug(&mut self, field: &Field, value: &dyn fmt::Debug) {
        if field.name() == "message" {
            self.0 += &format!("{value:?}");
        } else {
            self.0 += &format!(" {}={value:?}", field.name());
        }
    }
}

pub async fn worker(app: Arc<App>, mut errors: Receiver<String>) {
    while let Some(first) = errors.recv().await {
        let Some(to) = app.cfg.alert_email.as_deref().filter(|_| app.mailer.is_some()) else {
            continue;
        };
        tokio::time::sleep(Duration::from_secs(20)).await;
        let mut all = vec![first];
        while let Ok(e) = errors.try_recv() {
            all.push(e);
        }
        let subject = format!("Poshlover: {} error{}", all.len(), if all.len() == 1 { "" } else { "s" });
        let body = all.iter().take(30).cloned().collect::<Vec<_>>().join("\n\n");
        if let Err(e) = notify::send_email(&app, to, &subject, &body).await {
            // Not an error: that would trigger another alert.
            tracing::warn!("sending alert: {e:#}");
        }
        tokio::time::sleep(Duration::from_secs(580)).await;
    }
}
