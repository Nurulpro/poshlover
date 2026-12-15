CREATE TABLE coupons (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code         text NOT NULL UNIQUE,
    kind         text NOT NULL CHECK (kind IN ('percent', 'fixed', 'free_delivery')),
    value        int  NOT NULL DEFAULT 0,
    max_discount int  CHECK (max_discount > 0),       -- cap for percent coupons
    min_subtotal int  NOT NULL DEFAULT 0 CHECK (min_subtotal >= 0),
    starts_on    date,                                -- both days included, Dhaka time
    ends_on      date,
    max_uses     int  CHECK (max_uses > 0),
    per_customer int  CHECK (per_customer > 0),
    active       boolean NOT NULL DEFAULT true,
    created_at   timestamptz NOT NULL DEFAULT now(),
    CHECK (kind = 'free_delivery' OR value > 0),
    CHECK (kind <> 'percent' OR value <= 100)
);

ALTER TABLE orders
    ADD COLUMN discount    int NOT NULL DEFAULT 0,
    ADD COLUMN coupon_id   uuid REFERENCES coupons (id) ON DELETE SET NULL,
    ADD COLUMN coupon_code text,
    -- What Meta needs to match a sale to an ad. Cleared once it has been sent.
    ADD COLUMN ad_context  jsonb;
CREATE INDEX orders_coupon_idx ON orders (coupon_id) WHERE coupon_id IS NOT NULL;
CREATE INDEX orders_ad_idx ON orders (created_at) WHERE ad_context IS NOT NULL;

CREATE TABLE reviews (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    order_id   uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    name       text NOT NULL,
    rating     int  NOT NULL CHECK (rating BETWEEN 1 AND 5),
    body       text NOT NULL DEFAULT '',
    photos     text[] NOT NULL DEFAULT '{}',
    status     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'hidden')),
    reply      text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (order_id, product_id)
);
CREATE INDEX reviews_product_idx ON reviews (product_id, created_at DESC) WHERE status = 'approved';

CREATE TABLE wishlist (
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    product_id uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, product_id)
);
