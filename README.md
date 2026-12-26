# ShopEngine

ShopEngine is a full-stack e-commerce app with a React storefront, an Express API, and Stripe Checkout. Customers browse products, manage a cart, and track their orders. Admins manage the catalog and stock and view sales analytics.

[Live demo](https://shopengine-harsh.onrender.com/) | [Checkout benchmarks](benchmarks/README.md)

## Features

- **Storefront** — Browse featured products and categories, manage the cart, and apply coupons. Sold-out products have grayscale photos and disabled purchase controls. Checkout names items that exceed available stock.
- **Customer accounts** — Sign in with email and password or Google. The account page shows the customer's email, order history, totals, and fulfillment or refund status.
- **Payments** — Stripe Checkout uses prices from the product catalog and supports idempotent session creation. ShopEngine verifies signed webhooks and deduplicates paid sessions.
- **Order fulfillment** — A background worker reserves stock, confirms orders, and restores reservations and requests refunds if fulfillment fails. Confirmed orders show a celebration that respects reduced-motion preferences.
- **Admin and operations** — Create and delete products, manage featured listings and stock, view sales analytics, and monitor API responses and order states through Prometheus.

## Technology stack

| Layer | Tools |
| --- | --- |
| Frontend | React, Vite, Zustand, Tailwind CSS, Axios |
| Backend | Node.js, Express, Mongoose |
| Data | MongoDB replica set, Redis |
| Authentication | JWT access and refresh cookies, bcrypt, Google Sign-In |
| Payments and media | Stripe Checkout, Cloudinary |
| Local services and monitoring | Docker Compose, Prometheus |

## Run locally with Docker

Install Docker with Compose, then clone the repository.

```sh
git clone https://github.com/harshmunjal20/ShopEngine.git
cd ShopEngine
```

Create `.env` in the repository root, next to `compose.yaml`.

```dotenv
CLIENT_URL=http://localhost:5000
ACCESS_TOKEN_SECRET=replace_me
REFRESH_TOKEN_SECRET=replace_me
STRIPE_SECRET_KEY=sk_test_replace_me
STRIPE_WEBHOOK_SECRET=

CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
GOOGLE_CLIENT_ID=
```

Generate separate JWT secrets by running this command twice and copying one output into each setting.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Use a Stripe sandbox secret key for local checkout. Fill in the Cloudinary settings to upload product photos. For Google Sign-In, set `GOOGLE_CLIENT_ID` and use the same web client ID in [the frontend provider](Frontend/src/main.jsx). Add the storefront URL to that OAuth client's authorized JavaScript origins. Keep `.env` out of Git.

```sh
docker compose up -d --build
```

| Service | Local URL |
| --- | --- |
| Storefront | [localhost:5000](http://localhost:5000) |
| Prometheus | [localhost:19090](http://localhost:19090) |
| Raw metrics | [localhost:5000/metrics](http://localhost:5000/metrics) |

Compose starts a local MongoDB replica set and Redis and supplies their connection URLs to the app. A fresh MongoDB volume starts with an empty catalog. Sign up in the local storefront, then promote your local account using the following command. Replace the sample email with your signup email, then sign out and back in.

```sh
docker compose exec mongo mongosh shopengine
```

```javascript
db.users.updateOne({ email: "you@example.com" }, { $set: { role: "admin" } })
```

Open **Dashboard** to create products and set stock. Products created before stock tracking was added remain untracked until an admin sets a stock count.

## Run without Docker

Use Node.js 22.12 or later, a MongoDB replica-set connection string, and a Redis connection URL. In the root `.env`, set `MONGO_URL`, `UPSTASH_REDIS_URL`, `PORT=5000`, and `CLIENT_URL=http://localhost:5173`, along with the credentials above. The Express development CORS configuration allows the Vite origin on port 5173.

In one terminal at the repository root:

```sh
npm ci
npm run dev
```

In a second terminal at the repository root:

```sh
npm --prefix Frontend ci
npm --prefix Frontend run dev
```

Open [localhost:5173](http://localhost:5173).

## Stripe webhooks and fulfillment

For local webhook testing, use a Stripe CLI listener in the same sandbox as your secret key.

```sh
stripe login
stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded --forward-to http://localhost:5000/api/payments/webhook
```

Put the listener's `whsec_...` value in `STRIPE_WEBHOOK_SECRET` and keep the listener running. Restart the backend to apply it. For Compose, run `docker compose up -d --force-recreate app`. For a deployed app, configure an HTTPS destination at `/api/payments/webhook` for the same events and use that destination's signing secret.

```mermaid
flowchart LR
    A[Paid Stripe session] --> B[Queue order by session ID]
    B --> C[Reserve stock]
    C --> D[Confirm order and consume coupon]
    C -->|Stock unavailable| F[Request Stripe refund]
    D -->|Coupon unavailable| E[Restore reserved stock]
    E --> F
    F --> G[Record refund status]
```

The checkout return page can also verify payment and queue the order. Both entry points use the Stripe Checkout Session ID as the order key. Each worker transaction checks the prior order state so a retry cannot reserve or release the same stock twice. Orders in `refund_review` require follow-up in Stripe.

## Main API routes

| Area | Endpoints |
| --- | --- |
| Authentication | `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/refresh-token`, `POST /api/auth/google`, `GET /api/auth/profile` |
| Storefront | `GET /api/products/featured`, `GET /api/products/category/:category`, `GET /api/products/recommendations` |
| Admin products | `GET /api/products`, `POST /api/products`, `PATCH /api/products/:id/stock`, `PATCH /api/products/:id` (toggle featured), `DELETE /api/products/:id` |
| Cart | `GET /api/cart`, `POST /api/cart`, `PUT /api/cart/:id`, `DELETE /api/cart` |
| Coupons | `GET /api/coupons`, `POST /api/coupons/validate` |
| Checkout | `POST /api/payments/create-checkout-session`, `POST /api/payments/checkout-success`, `POST /api/payments/webhook` |
| Order history | `GET /api/orders?page=1` (signed-in customer's orders) |
| Admin analytics | `GET /api/analytics` |
| Metrics | `GET /metrics` when `ENABLE_METRICS=true` |

## Monitoring and verification

Compose enables metrics, and [Prometheus](prometheus.yml) scrapes the app every 15 seconds. Query `shopengine_orders` for order counts by state or `sum by (status) (rate(shopengine_http_responses_total[5m]))` for API response rates by HTTP status. Set `PROMETHEUS_PORT` in `.env` to override the default host port of 19090.

Run the checkout tests after installing the root dependencies.

```sh
node --test test/checkout.test.js
```

The [benchmark report](benchmarks/README.md) includes the workload, raw results, and rerun commands. The controlled retry test reduced redundant Checkout Sessions from 160 to zero. In Stripe sandbox verification, three last-unit trials each confirmed one of two paid orders, and 35 webhook replays produced zero additional sandbox charges.

## Project layout

```text
Backend/
  Models/           MongoDB schemas
  controllers/      Authentication, catalog, cart, and payment logic
  routes/           HTTP endpoints
  middlewares/      Authentication and authorization checks
  services/         Fulfillment worker and metrics
Frontend/
  src/              Pages, components, and Zustand stores
  public/           Static assets
benchmarks/         Benchmark harnesses and measured results
test/               Checkout tests
compose.yaml        Local app, MongoDB, Redis, and Prometheus services
Dockerfile          Production frontend and backend image
prometheus.yml      Scrape configuration
```

## Screenshots

<details>
<summary>View the storefront, cart, checkout, and admin screens</summary>

* Home Page
  <img width="1890" height="887" alt="Screenshot 2026-06-09 194722" src="https://github.com/user-attachments/assets/7a466156-5af8-4671-8cb2-5f2d1707e581" />

* Product Listing Page
  <img width="1903" height="912" alt="Screenshot 2026-06-09 194742" src="https://github.com/user-attachments/assets/a2039c1c-b5d1-4127-a5a4-a3603e5276be" />

* Cart Page
  <img width="1887" height="886" alt="Screenshot 2026-06-09 194758" src="https://github.com/user-attachments/assets/d9e464ff-4c52-416f-b1e9-29a6a387183c" />

* Checkout Page
  <img width="1918" height="892" alt="Screenshot 2026-06-09 194859" src="https://github.com/user-attachments/assets/dee9ebaf-3d39-463f-a676-ef9f19f280e6" />

* Admin Dashboard
  <img width="1861" height="884" alt="Screenshot 2026-06-09 194930" src="https://github.com/user-attachments/assets/2c21a5cb-a674-4978-b934-d126e947062b" />

</details>

## Contributing

Create a feature branch, run the relevant tests, and open a pull request with a description of the change and how you verified it.

**Author:** Harsh Munjal
