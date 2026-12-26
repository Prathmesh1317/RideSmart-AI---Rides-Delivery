# RideSmart AI — UPI QR payment update (test mode)

## Replace/add these files only
This patch is based on **RideSmart-AI-Smart-Booking-OTP-Payment-Update.zip** (the version with mobile OTP, discounts and payment status).
Extract the ZIP and merge its folders into your existing RideSmart project root. Back up your existing files first.

Replace:
- backend/models.js (two new optional fields, existing records remain)
- backend/payments.js
- backend/server.js
- frontend/package.json
- frontend/package-lock.json
- frontend/src/main.jsx
- frontend/src/PaymentDashboard.jsx
- frontend/src/RideOptions.jsx
- frontend/src/rideOptions.css

Add:
- frontend/src/UpiQrPayment.jsx
- tests/upi-qr.test.js
- UPI-QR-UPDATE.md (this guide)

Do not replace `backend/.env`, delete your MongoDB database, rerun seed, or reinstall/retrain ML. Keep existing OTP, JWT, database and other settings.

## 1. Enable test-mode payment in Windows CMD

The screenshot errors mean the backend does not have Razorpay **TEST** API keys configured.

1. Sign in to the Razorpay Dashboard: https://dashboard.razorpay.com/
2. Switch to **Test Mode**. Generate a test API Key ID and Key Secret from Account & Settings / API Keys (the dashboard location may vary). Enable test UPI and automatic payment capture for the account if needed.
3. In a CMD window in your project root:

    cd backend
    notepad .env

Set or update these lines using the actual values from your Razorpay test account:

    RAZORPAY_KEY_ID=rzp_test_YOUR_ACTUAL_KEY_ID
    RAZORPAY_KEY_SECRET=YOUR_ACTUAL_TEST_KEY_SECRET

Replace both placeholders; don't copy them literally. Do not use live keys, commit the secret to GitHub, take screenshots of the secret or paste it into frontend files.

Keep all existing settings (MONGO_URI, JWT_SECRET, CLIENT_URL and existing OTP configuration). Save the file.

4. Stop the running backend with Ctrl+C, then run from backend:

    npm start

5. Open another CMD in your project root:

    cd frontend
    npm install
    npm run dev

Visit the localhost URL printed by Vite (usually http://localhost:5173). Refresh the page or sign out/sign in if the dropdown still shows an old state. Keep MongoDB running. Existing Python ML service commands are unchanged.

## 2. Test the scanner

- Select UPI after ride, or Prepaid UPI when booking a new taxi; complete your existing OTP steps.
- Prepaid UPI: driver sends offer, customer accepts, then presses Scan & Pay before pickup. The existing backend calculates the best eligible discount and prevents pickup until a verified payment.
- UPI after ride or an older unpaid completed booking without a previous checkout order: press **Scan & Pay (UPI test)** after completion.
- The modal displays the server-calculated amount and a QR image for the individual Razorpay hosted test Payment Link. Scan using the **phone's camera**, or click Open test payment page.
- Select the UPI test option if available. Enter Razorpay's test VPA **success@razorpay** to simulate success; **failure@razorpay** simulates failure. Follow any test prompts that Razorpay displays.
- Return to RideSmart and press **Check payment status**. Only after verified capture of the correct amount, currency and payment method will it show Paid. The dashboard refreshes for the customer, driver and admin through the existing API and Socket.IO system.
- Scan & Pay reopens the same link instead of creating an extra one. Links expire after 24 hours. Expired links and uncertain provider responses need admin review before another attempt; the patch does not silently issue replacement payment links.
- Existing checkout orders, including previous UPI checkout orders, and card payments preserve the old Razorpay Checkout flow. Cash stays unchanged.
- Cancellation of a prepaid booking: backend attempts to close the unexpired QR link, checks capture, and requests the existing full-refund flow if money was captured in test mode. Refund status remains pending/review until confirmed. Never interpret an uncertain result as a completed refund.

Important: this is a scannable URL, not a native UPI merchant QR. Razorpay documents UPI test payments and live-mode UPI Intent/QR payments separately. The existing project uses test-only credentials by design. Actual GPay/PhonePe bank payments require a live merchant account, KYC, appropriate enabled payment products and a separately reviewed live integration. No real money is transferred in this test flow.

Optional signed webhook: existing `/api/payments/webhook` endpoint also supports `payment_link.paid`, `payment_link.cancelled`, `payment_link.expired` and existing order/payment/refund events. The public HTTPS backend URL (not localhost), `RAZORPAY_WEBHOOK_SECRET`, and matching test webhook setup are required. Otherwise use Check payment status manually.

## 3. Easy explanation for HR

Payment flow:
1. React calls POST /api/pay/:id/qr with the booking ID and JWT.
2. Express checks that the user owns the booking, calculates the amount from MongoDB, and asks Razorpay to create one TEST Payment Link.
3. React uses the qrcode JavaScript package to convert the link URL into a QR image.
4. A phone camera scans the image and opens the test payment page.
5. React calls POST /api/pay/:id/sync. Node fetches the Razorpay link and order payments using server-only test keys.
6. MongoDB records Paid only when the gateway confirms the expected captured UPI payment. The existing dashboards refresh.

A QR is a way to open a payment page. It does not prove that a payment succeeded. This is why verification is done on the server, not in the React component.

The extra schema fields are paymentLinkId and paymentLinkStatus. All old booking records remain; adding optional fields does not require a database migration. This code uses existing JavaScript, React, Node, Express and MongoDB; qrcode is a small JavaScript supporting package.

## 4. Testing

From the RideSmart project root:
    node --test tests/upi-qr.test.js tests/maps.test.js

From frontend:
    npm run build

The local test uses controlled simulated provider responses; it is not a real Razorpay or MongoDB integration test.

- Backend and map test suites: 14 passed, 0 failed.
- Frontend production build: passed.
- Browser smoke test (mock API): passed — QR PNG rendered, correct amount, hosted link, Pending status, mobile dialog width, Check payment status, and Paid state after the mock server confirmed payment. QR image was generated but not independently decoded on a physical phone.
- Real Razorpay test payment, live phone scan, configured webhook delivery, and MongoDB connectivity: not tested in this environment because actual merchant credentials and a running MongoDB server were unavailable. Follow steps above to verify on your PC.

Razorpay documentation:
- https://razorpay.com/docs/payments/payment-gateway/quick-integration/integration-steps/
- https://razorpay.com/docs/api/payments/payment-links/create-standard/
- https://razorpay.com/docs/api/payments/payment-links/fetch-id-standard/
- https://razorpay.com/docs/api/payments/payment-links/customise-payment-methods/
