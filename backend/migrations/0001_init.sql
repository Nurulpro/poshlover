-- Money is stored as whole taka.

CREATE TABLE users (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email         text NOT NULL,
    name          text NOT NULL,
    phone         text NOT NULL DEFAULT '',
    password_hash text NOT NULL,
    role          text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE categories (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug       text NOT NULL UNIQUE,
    name       text NOT NULL,
    department text NOT NULL CHECK (department IN ('fashion', 'beauty')),
    position   int  NOT NULL DEFAULT 0
);

CREATE TABLE products (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug        text NOT NULL UNIQUE,
    name        text NOT NULL,
    brand       text NOT NULL DEFAULT '',
    description text NOT NULL DEFAULT '',
    category_id uuid NOT NULL REFERENCES categories (id),
    status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
    -- Fashion: material, fit, care. Beauty: skin_types[], ingredients, how_to_use.
    attributes  jsonb NOT NULL DEFAULT '{}',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX products_category_idx ON products (category_id);

CREATE TABLE variants (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id       uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    sku              text NOT NULL UNIQUE,
    size             text NOT NULL DEFAULT '',  -- garment size, or volume for beauty
    color            text NOT NULL DEFAULT '',  -- colour, or shade name for beauty
    color_hex        text NOT NULL DEFAULT '',
    color_family     text NOT NULL DEFAULT '',  -- broad colour used by the filter
    price            int  NOT NULL CHECK (price > 0),
    compare_at_price int  CHECK (compare_at_price > price),
    stock            int  NOT NULL DEFAULT 0 CHECK (stock >= 0),
    batch_no         text NOT NULL DEFAULT '',
    expires_on       date,
    position         int  NOT NULL DEFAULT 0,
    UNIQUE (product_id, size, color)
);

CREATE TABLE product_images (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    key        text NOT NULL,
    alt        text NOT NULL DEFAULT '',
    color      text NOT NULL DEFAULT '',  -- set when the image shows one colour only
    position   int  NOT NULL DEFAULT 0
);
CREATE INDEX product_images_product_idx ON product_images (product_id);

CREATE SEQUENCE order_number_seq START 10001;

CREATE TABLE orders (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    number          text NOT NULL UNIQUE DEFAULT 'PL-' || nextval('order_number_seq'),
    access_token    text NOT NULL,          -- lets guests open their own order
    idempotency_key text NOT NULL UNIQUE,   -- a double submit returns the same order
    user_id         uuid REFERENCES users (id) ON DELETE SET NULL,
    status          text NOT NULL CHECK (status IN
                        ('pending_payment', 'placed', 'packed', 'shipped', 'delivered', 'cancelled')),
    payment_method  text NOT NULL CHECK (payment_method IN ('cod', 'sslcommerz', 'bkash')),
    payment_status  text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN
                        ('unpaid', 'paid', 'refund_due', 'refunded')),
    name            text NOT NULL,
    phone           text NOT NULL,
    email           text NOT NULL DEFAULT '',
    address         text NOT NULL,
    area            text NOT NULL,
    district        text NOT NULL,
    note            text NOT NULL DEFAULT '',
    subtotal        int  NOT NULL,
    shipping        int  NOT NULL,
    total           int  NOT NULL,
    expires_at      timestamptz,            -- unpaid online orders are released after this
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_user_idx ON orders (user_id, created_at DESC);
CREATE INDEX orders_created_idx ON orders (created_at DESC);
CREATE INDEX orders_pending_idx ON orders (expires_at) WHERE status = 'pending_payment';

CREATE TABLE order_items (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id   uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    variant_id uuid REFERENCES variants (id) ON DELETE SET NULL,
    -- Copied at purchase time so later product edits don't change old orders.
    name       text NOT NULL,
    slug       text NOT NULL,
    sku        text NOT NULL,
    size       text NOT NULL,
    color      text NOT NULL,
    image_key  text NOT NULL DEFAULT '',
    price      int  NOT NULL,
    qty        int  NOT NULL CHECK (qty > 0)
);
CREATE INDEX order_items_order_idx ON order_items (order_id);

CREATE TABLE payments (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id     uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    provider     text NOT NULL,
    provider_ref text,                      -- gateway session / paymentID
    txn_id       text,                      -- bank or bKash transaction ID once paid
    amount       int  NOT NULL,
    status       text NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'paid', 'failed')),
    raw          jsonb NOT NULL DEFAULT '{}',
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (provider, provider_ref)
);
CREATE INDEX payments_order_idx ON payments (order_id);
