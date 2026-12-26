# RideSmart AI
Independent educational web recreation of the uploaded taxi/parcel ecosystem. Not the original proprietary native app. Five role portals share one React frontend, Express API and MongoDB database. Python FastAPI serves trained demo models.

## Windows CMD setup
Install Node.js 20+, Python 3.11+, MongoDB Community (start its service), and optionally Git. Extract ZIP. Open three CMD windows in the extracted RideSmart folder.

Terminal 1:
```
cd ml
python -m venv .venv
.venv\Scripts\activate.bat
pip install -r requirements.txt
python -m uvicorn main:app --port 8000
```
Terminal 2:
```
cd backend
copy .env.example .env
npm install
npm run seed
npm start
```
Edit .env before starting: use a strong unique JWT_SECRET and your MongoDB URI. Optional Razorpay TEST credentials only. Never commit secrets.
Terminal 3:
```
cd frontend
npm install
npm run dev
```
Open http://localhost:5173. Login rider@demo.test, driver@demo.test, admin@demo.test, vendor@demo.test or dispatch@demo.test. All seeded accounts use Demo12345! (local demo only; do not seed public deployment). Use separate browser tabs for rider and driver. Rider requests trip; driver offers; rider accepts; driver starts, shares GPS and completes; rider pays with configured Razorpay test keys. Admin approves registered non-rider users. Vendor and dispatch use shared booking flow for parcel and taxi respectively.

## Interview explanation
React renders forms and dashboards. Express validates requests and JWT; bcrypt hashes passwords. MongoDB stores users and rides. Socket.IO signals clients to refresh after changes. Driver counter-offer is stored on the ride. Owner selects offer; conditional database update prevents double acceptance. Leaflet shows driver coordinates using OSM tiles. GPS requires browser permission. Razorpay creates server-side orders and verifies payment signatures. Python trains Linear Regression for fare and XGBoost for demand on synthetic records; TF-IDF and Naive Bayes classify support intents. Voice uses browser speech recognition and selects booking type; user must enter addresses and confirm. No real-world accuracy is claimed.

## Scope and limitations
Implemented source: five role dashboards, taxi/parcel booking, bidding, trip lifecycle, history, approval, aggregate completed fare, map, manual GPS sharing, socket refresh, test payment integration, theme, three ML endpoints, voice intent assistance. Vendor and dispatcher are shared workflows, not complete restaurant inventory or hotel systems. Not implemented: native APK/iOS, background GPS, offline synchronization, push notifications, split payments, configurable commission, advanced fleet charts, multi-vendor catalog, production-grade dispatch and fraud prevention. Distance and estimated travel time are automatically calculated after both locations are selected. ML data is synthetic. No full end-to-end runtime test performed. Do not use for real payments or real passenger operations without security and concurrency review.

## Deployment
Git: initialize a repository and commit after checking .gitignore. Push to your own GitHub repository. Vercel: import repo, choose frontend as root, set VITE_API_URL to your deployed Express URL. Express/Socket.IO and FastAPI need separately hosted persistent services; configure MongoDB and CLIENT_URL. No deployment or GitHub repository has been created.

## Earlier video-inspired update (historical)
Reference: Ride Booking App.mp4 (sampled frames across 5:34). Updated blue/white responsive UI, admin navigation, driver green actions, vehicle selection, parcel recipient fields, pickup/drop-off labels, trip summary and persistent star rating. Driver online switch is local UI only. Existing GPS sharing is manual, not continuous; maps do not calculate routes. Fare and demand models use synthetic data. This is a web adaptation, not an exact native clone. Backend and Python syntax checked; no full integration test or payment verification performed.

## Map and AI update (16 Dec 2026)

### Use the new booking screen
1. Sign in as rider (vendor and dispatcher use the same booking form).
2. Type a pickup address including the city. Click **Search** (or press Enter). Select a matching result. Do the same for destination. Alternatively click **Choose on map** for either point, or use the pickup GPS button.
3. After both locations are selected, the road is calculated automatically: teal pickup, coral destination, teal road route. **Estimated distance (km)** and **Estimated travel time** are automatically filled and are read-only. No manual distance is needed.
4. AI fare and AI demand are automatically requested from the Python API. Choose a different vehicle to refresh predictions. To repeat a failed prediction, click the corresponding AI retry button. You may edit the offer fare for bidding if the ML API is unavailable.
5. Book the ride or parcel. The backend uses the server-calculated route distance and time, saving points, route geometry and ETA in MongoDB. The existing driver offer, acceptance, pickup and drop-off workflow is retained. Driver GPS is still manually shared, not continuous.
6. Public map/geocoding/routing services require an internet connection. The ETA is an OSRM driving-profile estimate, **not live traffic**. Search only public landmarks in the demo; avoid sending private addresses to public services. Search is explicit to comply with Nominatim's no-autocomplete rule. It defaults to India; configure GEOCODING_COUNTRY for another supported country. If lookup fails use the map pin option. If routing fails retry; the application never substitutes a fake road distance. Set a suitable configurable/self-hosted provider for production, rather than relying on public demo servers.

### Upgrade your Windows project safely
Extract this ZIP into a NEW folder. Keep your old project until you've tested the new one. Start MongoDB (same ridesmart database); existing data and login accounts are preserved. Stop the three old servers using Ctrl+C to free ports 4000, 8000 and 5173. Open the new extracted RideSmart folder in VS Code; use Command Prompt.

Terminal 1, from the RideSmart folder:
```cmd
cd ml
python -m venv .venv
.venv\Scripts\activate.bat
python -m pip install -r requirements.txt
python -m uvicorn main:app --port 8000
```
Check http://localhost:8000/docs or http://localhost:8000/health. It should report ready with the model names. XGBoost is preferred; if its runtime fails to load, the API reports the actual scikit-learn Gradient Boosting fallback. The fare model is Linear Regression. Both are trained on synthetic records and are not live or validated market forecasts. The model uses route distance, ETA, peak hour and vehicle for fare; time, weekday and vehicle for demand. Predictions update with the booking input.

Terminal 2, from the RideSmart folder:
```cmd
cd backend
copy .env.example .env
notepad .env
```
Save your previous settings in .env (keep the same MONGO_URI, existing JWT_SECRET, ML_URL=http://127.0.0.1:8000, CLIENT_URL=http://localhost:5173, and optional TEST payment keys). Optional map provider settings are in .env.example; default public endpoints work for a lightweight local demo.
```cmd
npm install
npm run seed
npm start
```
Terminal 3, from the RideSmart folder:
```cmd
cd frontend
npm install
npm run dev
```
Open http://localhost:5173, refresh, sign in. Demo credentials are unchanged: rider@demo.test / Demo12345!. Driver account: driver@demo.test; admin: admin@demo.test. Existing accounts may require admin approval.

### Files changed
- frontend/src/BookingPanel.jsx: explicit address search, map selection, automatic route and AI predictions, fare bidding.
- frontend/src/RouteMap.jsx: Leaflet markers, polyline, driver position and map fitting.
- backend/maps.js: Nominatim cache/queue, OSRM calculation, short-lived owner-specific route quote.
- backend/server.js and models.js: maps API, reliable ML forwarding, persisted road distance, ETA and geometry.
- ml/main.py: route-aware fare features, improved demand features, health and validation endpoints.
- tests/: map and ML tests. Run `node --test tests/maps.test.js` from RideSmart. To test Python endpoints, activate your ML venv and install httpx, then run `python tests/test_ml.py` from RideSmart.

Sources: https://operations.osmfoundation.org/policies/nominatim/ and https://project-osrm.org/docs/v26.5.0/http .


## Ivory × Teal × Coral design update

The frontend was redesigned using the requested exact brand colors:
- Warm Ivory `#F3EEE8` — main background
- Deep Teal Green `#17645F` — typography, navigation, route line, pickup marker
- Coral Orange `#FF6845` — main booking/login actions, accents, destination marker

The new login includes clearly labeled demo account shortcuts for all five roles, password visibility and the original registration workflow. The five portals share a responsive design system, with a welcome banner, stat cards, mobile bottom navigation, and dark mode. The booking form uses original AI-generated cartoon ride and parcel artwork; the actual Leaflet map remains interactive. Both illustration files are compressed WebP files bundled in `frontend/public/images/`. The illustrations are original static images with subtle hover transitions; no video/animated image generation is claimed.

The backend, database schemas and ML code are unchanged from the Maps-ML-Fixed version. Automatic road distance and ETA, AI fare/demand, GPS selection, trip bidding, rating, and test-payment integrations remain in the source. A small supporting dependency, Lucide React, supplies UI icons; no new application language/framework is introduced.

### Fastest upgrade for your already-running local project
1. Back up the older project.
2. Stop its frontend (Ctrl+C). Keep MongoDB, Express and Python ML running if they are the Maps-ML-Fixed version.
3. Extract this ZIP to a separate folder. Open `RideSmart/frontend` in CMD or VS Code, install dependencies and run:
```cmd
npm install
npm run dev
```
4. Open http://localhost:5173 and sign in. The frontend defaults to the same backend port 4000. If your backend URL differs, copy your old frontend .env settings.
5. For starting from a completely new folder, follow the earlier full Windows startup instructions. Keep the same MongoDB URI and existing JWT secret; do not delete your database.

Generated asset prompts are recorded in ASSETS.md. See TESTING.md for the current visual and regression checks.
