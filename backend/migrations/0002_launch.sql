-- Raising this signs the account out everywhere.
ALTER TABLE users ADD COLUMN session_version int NOT NULL DEFAULT 0;

ALTER TABLE orders
    ADD COLUMN phone_verified     boolean NOT NULL DEFAULT false,
    ADD COLUMN courier_id         text,         -- Steadfast consignment ID
    ADD COLUMN tracking_code      text,
    ADD COLUMN courier_status     text,         -- set once a parcel is booked
    ADD COLUMN courier_booking_at timestamptz,  -- a booking was sent; kept if the answer got lost
    ADD COLUMN courier_checked_at timestamptz;
CREATE INDEX orders_courier_idx ON orders (courier_checked_at NULLS FIRST)
    WHERE status = 'shipped' AND courier_status IS NOT NULL;

-- Texts and emails wait here, so a provider outage delays them but loses none.
CREATE TABLE messages (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id   uuid REFERENCES orders (id) ON DELETE CASCADE,
    channel    text NOT NULL CHECK (channel IN ('sms', 'email')),
    recipient  text NOT NULL,
    subject    text NOT NULL DEFAULT '',
    body       text NOT NULL,
    status     text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
    attempts   int  NOT NULL DEFAULT 0,
    next_at    timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_queue_idx ON messages (next_at) WHERE status = 'queued';
CREATE INDEX messages_order_idx ON messages (order_id);
