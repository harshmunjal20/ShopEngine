# Checkout Reliability & Performance Benchmark

ShopEngine implements a scalable checkout and asynchronous order fulfillment architecture using idempotent payment processing, webhook deduplication, concurrency-safe inventory management, eventual consistency, and Saga-based compensating transactions.

## Engineering Highlights

- Eliminated 100% of redundant checkout sessions under retry workloads.
- Reduced checkout session creation by 80% through idempotent payment processing.
- Prevented duplicate order creation across 200 simulated payment event replays.
- Maintained zero additional Stripe sandbox charges across 35 signed webhook replays.
- Prevented inventory overselling across all concurrent stock exhaustion trials.
- Successfully executed four full compensating refunds through Stripe.
- Achieved a median throughput of 41.30 confirmed orders/sec with a single fulfillment worker.

## 1. Benchmark Environment

The baseline implementation uses the checkout controller from `dc905d8`.

Both implementations were evaluated inside a local Docker application container against a temporary MongoDB replica-set database using the current indexed schema.

| Configuration | Value |
| --- | --- |
| Database | MongoDB replica set |
| Environment | Docker |
| Concurrent submissions | 24 |
| Checkouts per performance trial | 240 |
| Warm-up orders per version | 40 |
| Performance trials | 5 |
| Fulfillment workers | 1 |
| Payment provider | Stripe |

The initial benchmark stubbed Stripe session creation and retrieval. Separate Stripe sandbox tests validated payment and refund behavior using test PaymentIntents.

## 2. Idempotent Payment Processing

The checkout implementation uses idempotent request handling and webhook deduplication to prevent redundant payment operations and inconsistent order creation.

### Benchmark Results

| Metric | Baseline | Current | Improvement |
| --- | ---: | ---: | ---: |
| Checkout requests | 200 | 200 | — |
| Logical checkout attempts | 40 | 40 | — |
| Checkout sessions created | 200 | 40 | 80% reduction |
| Redundant checkout sessions | 160 | 0 | 100% reduction |
| Payment event replays | 200 | 200 | — |
| Unique paid sessions | 40 | 40 | — |
| Order records created | 40 | 40 | — |
| Duplicate order records | 0 | 0 | — |
| Inventory units deducted | 0 | 40 | Inventory allocation enabled |

The current implementation eliminated all 160 redundant checkout sessions while maintaining exactly one order record per unique paid session.

## 3. Saga-Based Order Fulfillment

The asynchronous fulfillment architecture separates payment processing from inventory allocation and order confirmation.

### Architecture

```text
Client Checkout Request
          |
          v
Idempotent Payment Processing
          |
          v
Stripe Payment Confirmation
          |
          v
Webhook Deduplication
          |
          v
Asynchronous Fulfillment Worker
          |
          v
Concurrency-Safe Inventory Allocation
          |
          +-- Success --> Order Confirmed
          |
          +-- Failure --> Compensating Transaction
                                  |
                                  v
                         Inventory Restoration
                         / Payment Refund
```

The architecture incorporates:

- Asynchronous background processing.
- Eventual consistency.
- Idempotent payment and order operations.
- Concurrency-safe inventory management.
- Saga-based compensating transactions.
- Automated payment refunds on fulfillment failures.

## 4. Order Fulfillment Throughput

Five timed trials were conducted using 240 distinct checkouts and 24 concurrent submissions per trial.

| Trial | Legacy Orders/sec | Saga Confirmed Orders/sec |
| --- | ---: | ---: |
| 1 | 322.67 | 51.51 |
| 2 | 284.99 | 41.95 |
| 3 | 236.02 | 39.76 |
| 4 | 361.42 | 41.30 |
| 5 | 343.11 | 37.52 |
| Median | 322.67 | 41.30 |

### Saga Performance Highlights

| Metric | Measured Result |
| --- | ---: |
| Median confirmed orders/sec | 41.30 |
| Peak observed orders/sec | 51.51 |
| Equivalent median orders/minute | 2,478 |
| Equivalent median orders/hour | 148,680 |
| Concurrent submissions | 24 |
| Fulfillment workers | 1 |
| Total timed Saga checkouts | 1,200 |

The legacy implementation measured order record creation without inventory allocation. The Saga implementation measured fully confirmed orders, including inventory allocation and order state transitions.

These measurements represent different processing workloads and are not a direct before-and-after throughput comparison. Minute and hourly rates are extrapolations, not sustained load-test results.

## 5. Stripe Sandbox Verification

The payment reliability benchmark created seven successful Stripe sandbox charges using test PaymentIntents.

The harness submitted simulated, signed Checkout webhook deliveries to the running application.

No live payment charges were created.

### Payment and Webhook Idempotency

| Metric | Result |
| --- | ---: |
| Successful sandbox charges before replay | 7 |
| Signed webhook replays | 35 |
| Successful sandbox charges after replay | 7 |
| Additional charges generated | 0 |
| Duplicate refunds | 0 |
| PaymentIntents with exactly one successful charge | 7/7 |

The application maintained exactly one successful charge per tested PaymentIntent across all webhook replays, without generating additional charges or repeated refunds.

This validates replay safety for existing payment attempts.

### Concurrent Inventory Management

Three independent trials simulated two paid checkout attempts competing for one available inventory unit.

| Trial | Paid Attempts | Confirmed | Refunded | Remaining Stock | Completion Time |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 2 | 1 | 1 | 0 | 3.115 s |
| 2 | 2 | 1 | 1 | 0 | 2.913 s |
| 3 | 2 | 1 | 1 | 0 | 2.554 s |

Results:

- Zero inventory overselling across all three trials.
- Zero negative inventory.
- Exactly one confirmed order per available inventory unit.
- All three unsuccessful paid attempts were refunded.
- Average paired completion time: 2.861 seconds.

### Compensating Transactions

The Saga fulfillment pipeline automatically executed compensating transactions when fulfillment could not be completed.

| Failure Scenario | Successful Refunds |
| --- | ---: |
| Concurrent stock exhaustion | 3/3 |
| Invalid coupon | 1/1 |
| Total | 4/4 |

The invalid-coupon trial successfully restored the reserved inventory unit and transitioned the order to `refunded` within 3.421 seconds.

Stripe confirmed all four full refunds.

## 6. Reliability Test Summary

| Validation Scenario | Result |
| --- | --- |
| Checkout request idempotency | PASS |
| Redundant checkout session elimination | PASS |
| Webhook replay protection | PASS |
| Duplicate order prevention | PASS |
| Additional charge prevention during webhook replay | PASS |
| Concurrent inventory allocation | PASS |
| Stock exhaustion handling | PASS |
| Inventory overselling prevention | PASS |
| Compensating refund execution | PASS |
| Inventory restoration after fulfillment failure | PASS |
| Duplicate refund prevention | PASS |

All listed scenarios passed within the tested workloads.

## 7. Reproduce the Benchmarks

### Start the Docker Environment

```powershell
docker compose up -d --build
```

### Checkout Reliability and Throughput Benchmark

```powershell
$baseline = (git show dc905d8:Backend/controllers/payment.controller.js) -join "`n"

$env:SHOPENGINE_BENCHMARK_BASELINE = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($baseline))

Get-Content -Raw benchmarks/checkout.mjs |
  docker compose exec -T -e SHOPENGINE_BENCHMARK_BASELINE -e NODE_NO_WARNINGS=1 app node --input-type=module

Remove-Item Env:SHOPENGINE_BENCHMARK_BASELINE
```

### Stripe Sandbox Reliability Benchmark

Configure the Stripe test API key and webhook signing secret before running:

```powershell
Get-Content -Raw benchmarks/sandbox.mjs |
  docker compose exec -T app node --input-type=module
```

### Source Revision

Baseline revision: `dc905d8`

Record the current implementation revision using:

```powershell
git rev-parse HEAD
```

## 8. Technology Stack

| Category | Technologies |
| --- | --- |
| Frontend | React.js |
| Backend | Node.js, Express.js |
| Authentication | JWT |
| Database | MongoDB |
| Supporting Infrastructure | Redis |
| Containerization | Docker |
| Monitoring | Prometheus |
| Payment Processing | Stripe |
| Architectural Patterns | Saga, Idempotency, Eventual Consistency, Compensating Transactions |

## 9. Benchmark Scope

All measurements were obtained in a controlled local Docker environment. Payment and refund verification used Stripe sandbox credentials.

The payment replay benchmark validates existing payment attempts rather than independently created payment attempts. Throughput results describe the tested workload and configuration and do not represent production-scale guarantees.