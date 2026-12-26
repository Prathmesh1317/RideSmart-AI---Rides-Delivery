"""RideSmart support: TF-IDF similarity over a curated app help dataset.
No external AI API, private account access, or generated account claims.
"""
import re
from collections import defaultdict
from sklearn.feature_extraction.text import TfidfVectorizer, ENGLISH_STOP_WORDS
from sklearn.metrics.pairwise import cosine_similarity

# Each topic contains varied example questions, an English answer, a Marathi
# answer, and a practical next step for a follow-up ("still not working").
HELP = {
    "ride": (
        ["book taxi", "need ride", "how can i book a cab", "how to make a booking", "booking kashi karu", "how to book", "how to request a ride", "where do i start booking", "taxi book karaychi aahe", "ride kashi book karu", "गाडी कशी बुक करू", "राईड बुक कशी करू", "राइड बुक करायची आहे", "कॅब बुकिंग कसे करावे", "cab kaise book karu"],
        "Open Home → Taxi rides. Search and select the pickup and destination (or choose pins on the map). Select your vehicle, check the distance, ETA and offer fare, then press Book ride. Accept a driver's offer in Bookings.",
        "Home → Taxi rides निवडा. Pickup आणि Destination शोधून योग्य location निवडा. Vehicle, अंतर, वेळ व भाडे तपासा आणि Book ride दाबा. Bookings मध्ये driver ची offer स्वीकारा.",
        "If Book ride is disabled, check that both locations are selected, a road route has loaded and a positive offer fare is entered."
    ),
    "parcel": (
        ["send parcel", "parcel delivery", "how can i deliver a package", "send documents to someone", "send a package to my friend", "transport documents", "what details are needed for courier", "what details do i need for a parcel", "parcel recipient information", "courier booking", "parcel kasa pathavu", "पार्सल कसे पाठवू", "parcel kaise bheju"],
        "Open Home → Parcel delivery. Select pickup and delivery locations. Fill in recipient name, phone and package description. Review the route and offer fare, then select Confirm delivery. Driver offers appear in Bookings.",
        "Home → Parcel delivery निवडा. Pickup व delivery location निवडा. Recipient name, phone आणि package description भरा. Route व fare तपासून Confirm delivery दाबा.",
        "If Confirm delivery is unavailable, verify both locations, the recipient fields and a positive fare."
    ),
    "address": (
        ["pickup address not found", "destination is not showing", "location search no results", "search address not working", "cannot find village or landmark", "where to enter pickup", "address select kasa karu", "location sapadat nahi", "पत्ता सापडत नाही", "address nahi mil raha"],
        "Type the landmark and city in Pickup or Destination, press Search, then select one of the results. Typing alone does not select a location. If the address is missing, press Choose on map and click the correct point.",
        "Pickup किंवा Destination मध्ये landmark व शहर लिहा, Search दाबा आणि result निवडा. फक्त address लिहिल्याने location select होत नाही. पत्ता न मिळाल्यास Choose on map वापरा.",
        "Check your internet connection. Try a nearby public landmark or select the location on the map instead of searching."
    ),
    "route": (
        ["distance not calculated", "estimated distance empty", "route not showing", "map blank", "how many km automatic", "travel time not displaying", "is eta live traffic", "live traffic information", "eta not showing", "kilometers missing", "distance automatic nahi yet", "map disat nahi", "अंतर दिसत नाही", "route nahi aa raha"],
        "Select valid pickup and destination points from the search results or map. RideSmart requests the road route automatically and fills Estimated distance and Estimated travel time. If the route fails, use Recalculate route and check your internet. The ETA is a road estimate, not live traffic.",
        "Pickup व Destination चे योग्य points निवडा. त्यानंतर अंतर आणि वेळ आपोआप भरली जाईल. Route मिळत नसेल तर internet तपासा आणि Recalculate route दाबा. ETA हे अंदाजित driving time आहे.",
        "If both locations are selected but the route still fails, change one point or wait and retry. Public geocoding/routing services may be unavailable."
    ),
    "gps": (
        ["current location not working", "gps permission denied", "how to use my location", "location permission blocked", "share gps not updating", "driver location permission", "gps kasa chalu karu", "location permission nahi", "माझे लोकेशन दिसत नाही", "gps nahi chal raha"],
        "Allow location permission in your browser. Riders can press Use my current location for pickup. An assigned driver can press Share GPS during an accepted or in-progress trip. If GPS is unavailable, choose a pickup pin manually. Driver location updates when the driver shares it.",
        "Browser मध्ये location permission Allow करा. Customer ने Use my current location दाबावे. Driver ने accepted किंवा in-progress trip मध्ये Share GPS दाबावे. GPS उपलब्ध नसेल तर map वर pickup निवडा.",
        "Open browser site settings and allow location, then retry. For deployed sites, use HTTPS. On localhost, browser permission is still required."
    ),
    "fare": (
        ["ai fare not working", "fare prediction blank", "how is fare calculated", "price estimation wrong", "price not showing", "fare too high", "ai fare retry", "bhade kase tharavtat", "fare kiti", "भाडे किती येईल", "ai fare nahi dikha raha"],
        "Choose both locations first so a road route is available. AI fare uses Linear Regression based on distance, duration, vehicle and peak hours. Press AI fare · retry if needed. You can enter a positive Offer fare manually if the estimate fails. The driver's accepted offer determines the booked fare.",
        "दोन्ही location निवडल्यावर Linear Regression model अंतर, वेळ, vehicle आणि peak hour वरून भाड्याचा अंदाज देते. AI fare · retry दाबा. अंदाज न मिळाल्यास Offer fare मध्ये स्वतः रक्कम भरा. Driver ची स्वीकारलेली offer अंतिम भाडे ठरवते.",
        "If ML connection is not confirmed, a project operator should start the Python ML server on port 8000 and retry. Model training uses synthetic data, not actual market fares."
    ),
    "demand": (
        ["ai demand not working", "demand prediction blank", "what is demand", "why demand is high", "how many requests predicted", "ai demand meaning", "demand nahi disat", "डिमांड म्हणजे काय", "demand nahi aa raha"],
        "AI demand estimates demo ride requests from hour, weekday and vehicle using the trained demand model. Select both route points and press AI demand · retry if it is blank. The estimate uses synthetic data and does not show actual live drivers or real booking demand.",
        "AI demand हा वेळ, आठवड्याचा दिवस व vehicle वरून demo ride requests चा अंदाज आहे. Route निवडा व AI demand · retry दाबा. हा synthetic data वर आधारित अंदाज आहे, वास्तविक live demand नाही.",
        "If retry fails, check the ML connection and ask the project operator to start or restart the FastAPI server."
    ),
    "ml": (
        ["ml connection not confirmed", "ai service offline", "cannot reach ai ml server", "fastapi not running", "ai prediction service unavailable", "ai server error", "ml server start kasa karu", "एआय सर्व्हर बंद आहे"],
        "The AI service is not necessarily running. For a local setup, open the ml folder in CMD, activate .venv with .venv\\Scripts\\activate.bat, then run python -m uvicorn main:app --port 8000. Check http://localhost:8000/health and retry. If you are a customer on a hosted site, contact the app operator.",
        "Local project मध्ये ml folder मधून CMD उघडा. .venv\\Scripts\\activate.bat चालवा आणि python -m uvicorn main:app --port 8000 ही command चालवा. http://localhost:8000/health तपासा. Hosted app असल्यास operator ला कळवा.",
        "Check that the backend ML_URL points to the running Python service and that dependencies from requirements.txt are installed."
    ),
    "offers": (
        ["no driver accepts booking", "waiting for driver", "driver not coming", "no offers received", "how to accept driver offer", "counter offer meaning", "driver offer kasa accept karu", "driver milat nahi", "ड्रायव्हर मिळत नाही", "driver nahi mil raha"],
        "Go to Bookings. If your ride says Waiting for driver, a driver must send an offer. When offers appear, choose Accept ₹… on the one you want. If no offers appear, wait or cancel an eligible booking; the chatbot cannot assign a driver.",
        "Bookings मध्ये Waiting for driver असल्यास driver ची offer येणे आवश्यक आहे. Offer आल्यावर Accept ₹… दाबा. Offer मिळत नसेल तर थांबा किंवा पात्र booking cancel करा.",
        "For the local demo, sign in with the driver account in a separate browser tab, go online and send an offer. A real customer should not use someone else's driver account."
    ),
    "tracking": (
        ["track my ride", "where is the parcel", "status of my parcel", "track delivery driver", "locate delivery driver", "find my assigned driver", "where is my driver", "track parcel status", "where is my package", "how to see delivery progress", "driver on map not moving", "driver kuthe aahe", "parcel kuthe aale", "माझे पार्सल कुठे आहे", "driver kahan hai"],
        "Open Bookings or Deliveries to check the booking's status. The Home trip map can show the last shared driver location. Waiting, Driver on the way, In progress and Completed indicate the trip stages. The assistant cannot see your current parcel or ride status itself.",
        "Bookings किंवा Deliveries मध्ये status तपासा. Home च्या map वर driver ने शेवटचे share केलेले location दिसू शकते. Chatbot ला तुमच्या ride किंवा parcel चा प्रत्यक्ष status माहीत नसतो.",
        "If the driver marker is missing, the assigned driver must allow GPS and press Share GPS while the trip is active."
    ),
    "cancel": (
        ["cancel ride", "stop booking", "cancel taxi", "how do i cancel my parcel", "cannot cancel booking", "cancel button missing", "ride cancel kashi karu", "booking cancel karaychi", "बुकिंग रद्द कशी करू", "cancel kaise kare"],
        "Open Bookings and find the trip. Press Cancel if the ride is still requested or accepted and unpaid. In-progress and completed rides cannot be cancelled using the current app. The chatbot will not cancel anything on your behalf.",
        "Bookings मध्ये संबंधित ride निवडा. Requested किंवा Accepted आणि unpaid असल्यास Cancel दाबा. In-progress किंवा completed ride रद्द करता येत नाही.",
        "If Cancel is missing, check the booking status and payment. Do not submit another ride just to cancel the first one."
    ),
    "payment": (
        ["payment failed", "refund money", "fare payment", "how to pay for ride", "razorpay not opening", "payment deducted but unpaid", "cannot pay trip", "pay online", "payment kasa karu", "paisa katla", "पैसे कसे द्यावे", "payment fail ho gaya"],
        "Open a completed trip in Bookings and choose Pay with Razorpay. This project uses Razorpay test mode only. If a payment fails, check the connection and payment status before retrying. If money appears deducted, do not pay again until the status is checked; contact the app operator or payment provider. The chatbot cannot issue refunds.",
        "Bookings मधील completed trip वर Pay with Razorpay दाबा. हे test-mode payment आहे. Payment fail झाल्यास status तपासा; पैसे वजा झाले असल्यास लगेच पुन्हा payment करू नका. Operator किंवा payment provider शी संपर्क करा.",
        "For a local demo, Razorpay test key ID and secret must be set in the backend .env. Never share the secret, OTP or card details in chat."
    ),
    "history": (
        ["clear history", "delete completed ride", "remove past booking", "restore cleared rides", "where to see old trips", "booking history missing", "history kadhi clear karu", "जुनी राईड कशी काढू", "purani ride delete"],
        "Open Bookings or Deliveries. Completed trips have a Clear history button. Confirm to hide that trip from this account in this browser. Use Restore cleared rides to bring them back. Clearing history never deletes the database or admin records; an unpaid ride can be restored to pay.",
        "Bookings किंवा Deliveries मध्ये completed ride वर Clear history दाबा. Restore cleared rides ने ती पुन्हा दाखवता येते. Ride database मधून delete होत नाही; फक्त या browser मध्ये लपते.",
        "If you cannot find a previous trip, check the signed-in account and browser, then try Restore cleared rides."
    ),
    "rating": (
        ["rate driver", "give stars", "how to review trip", "submit rating", "rating not showing", "driver rating kasa deu", "रेटिंग कसे द्यावे"],
        "After the driver completes the trip, open the completed booking. In Trip summary, select a star from 1 to 5. The booking owner can submit the rating once.",
        "Trip पूर्ण झाल्यावर Bookings मधील Trip summary उघडा आणि 1 ते 5 star निवडा. Booking owner एकदाच rating देऊ शकतो.",
        "If the star buttons are missing, check that the trip is completed, belongs to your account, and has not already been rated."
    ),
    "login": (
        ["login problem", "cannot sign in", "invalid credentials", "wrong password", "forgot password", "login failed 401", "register new account", "sign up not working", "login hot nahi", "password visarlo", "लॉगिन होत नाही", "password bhool gaya"],
        "Check your email, password and account type. If you are running the local project, check that the backend and MongoDB are running. Register using Create account if needed. The current demo does not offer password reset; contact the app administrator for account help. Never share your password here.",
        "Email व password तपासा. Local project असल्यास backend आणि MongoDB सुरू असणे आवश्यक आहे. नवीन account साठी Create account वापरा. Password reset सध्या उपलब्ध नाही; admin शी संपर्क करा.",
        "If you see 403 or an approval message, your non-customer account may require admin approval. If the server is unreachable, check the backend on port 4000."
    ),
    "approval": (
        ["driver account not approved", "403 forbidden account", "registration approval", "how to approve vendor", "admin approve driver", "account pending", "approval kasa milavaycha", "अकाउंट मंजूर नाही"],
        "New driver, vendor and corporate dispatcher accounts need admin approval. An authorized administrator can open User approvals and select Approve for the correct account. Customers should wait for admin confirmation rather than trying to bypass approval.",
        "नवीन driver, vendor आणि corporate account ला admin approval लागते. Admin → User approvals मध्ये योग्य account वर Approve दाबू शकतो. मंजुरीसाठी admin शी संपर्क करा.",
        "Use your own registered email after approval. If sign-in still fails, check the account details with the administrator."
    ),
    "driver": (
        ["how driver accepts booking", "go online driver", "how to send counter offer", "driver pickup passenger", "complete ride driver", "driver availability", "driver ride kashi accept karu", "driver online kasa jau", "ड्रायव्हरने गाडी कशी सुरू करावी"],
        "In the Driver portal, choose Go online if offline. Review requested bookings and enter a fare in Counter offer, then Send offer. After the customer accepts, use Pick up passenger/Package, Share GPS when needed, and Drop off passenger/Deliver package to complete the trip. Online/offline here is a demo UI setting.",
        "Driver portal मध्ये Go online करा. Pending booking वर Counter offer भरा आणि Send offer दाबा. Customer स्वीकारल्यावर pickup, Share GPS आणि drop-off/delivery buttons वापरून trip पूर्ण करा.",
        "If the action button is missing, check whether that ride has been assigned to your driver account and whether the current status allows the action."
    ),
    "admin": (
        ["admin dashboard revenue", "command center live map", "how to view all rides", "how can admin see records", "driver approval dashboard", "total booking stats", "admin dashboard kasa baghu", "अ‍ॅडमिन डॅशबोर्ड"],
        "Sign in with an authorized admin account to open Command Center. Review totals, the selected active trip map, Bookings, Deliveries and User approvals. Customer-cleared history does not remove admin records. Completed fare total is the sum of completed fares, not necessarily money collected.",
        "Admin account मध्ये Command Center उघडा. Bookings, Deliveries, selected active trip map आणि User approvals पहा. Clear history केल्याने admin records हटत नाहीत. Completed fare total म्हणजे पूर्ण झालेल्या trips चे भाडे.",
        "If the dashboard is empty, confirm the backend and MongoDB are running and that bookings exist in the configured database."
    ),
    "vehicle": (
        ["choose vehicle", "change car bike auto", "which vehicle can i book", "switch taxi vehicle", "car instead of bike", "vehicle kasa badlu", "गाडी प्रकार बदल"],
        "Before booking a taxi, choose Car, Bike or Auto in the Vehicle menu. Changing the vehicle refreshes the AI estimates for your selected route. Parcel bookings use the Bike category in this demo.",
        "Taxi booking करताना Vehicle मध्ये Car, Bike किंवा Auto निवडा. Vehicle बदलल्यावर AI fare आणि demand पुन्हा मोजले जातात. Parcel साठी demo मध्ये Bike वापरले जाते.",
        "An already submitted booking does not have an edit-vehicle option. If it is still eligible for cancellation, cancel it and create a new booking."
    ),
    "connection": (
        ["app not working", "website not loading", "request failed check services", "backend unavailable", "server not reachable", "page stuck", "the page is stuck and request failed", "page request error", "booking failed", "something went wrong", "app chalat nahi", "website open hot nahi", "ॲप चालत नाही", "app nahi chal raha"],
        "Refresh the page, check your internet, and try again. For a local project, keep MongoDB, Node backend (port 4000), Python ML (8000) and frontend (5173) running. If only one feature fails, tell me its name and the error message, without sharing passwords or keys.",
        "Page refresh करा, internet तपासा व पुन्हा प्रयत्न करा. Local project मध्ये MongoDB, Node backend (4000), Python ML (8000) आणि frontend (5173) सुरू ठेवा. कोणता feature अडतो आणि error काय येतो ते सांगा.",
        "Check the appropriate terminal for an error and share only the error message, not .env contents or personal data."
    ),
    "voice": (
        ["voice booking", "how to use voice support", "use voice chat", "microphone not working", "how to speak to chatbot", "voice input permission", "speech recognition unavailable", "mic chalat nahi", "आवाजाने प्रश्न कसा विचारू"],
        "Press Speak in AI Support, allow microphone access and say your question. Review the recognized text before pressing Send. Voice recognition depends on browser support; use typed questions if it is unavailable. Voice questions do not automatically book a ride.",
        "AI Support मध्ये Speak दाबा आणि microphone permission Allow करा. प्रश्न बोला, आलेला मजकूर तपासा आणि Send दाबा. Voice support नसल्यास प्रश्न टाइप करा.",
        "Try Chrome or Edge with microphone permission. If speech recognition is blocked, use the text field."
    ),
    "edit": (
        ["change destination after booking", "edit pickup after requesting", "change booking address", "wrong pickup booked", "can i modify my ride", "pickup badlaycha aahe", "बुकिंगचा पत्ता बदलायचा"],
        "Before booking, edit the address and select the new location to recalculate the route. After booking, this demo does not support changing the pickup or destination. Cancel an eligible unpaid ride and create a corrected booking if necessary.",
        "Booking करण्यापूर्वी address बदलून नवीन location निवडा. Booking झाल्यावर pickup/destination edit करता येत नाही. पात्र unpaid booking cancel करून नवीन booking करा.",
        "If the ride is already in progress or completed, contact the app operator for assistance rather than making a duplicate booking."
    ),
    "support_contact": (
        ["contact customer support", "how to reach human support", "support phone number", "report a problem", "driver complaint", "parcel lost or damaged", "contact the app owner", "customer care number", "customer support kasa contact karu", "तक्रार कशी करावी"],
        "This demo has no integrated human-support hotline or complaint-ticket system. If you have an unresolved booking, damaged parcel or driver complaint, contact the person or organization operating your RideSmart instance. Keep the booking details and error screenshot for them, without sharing passwords or payment secrets.",
        "या demo मध्ये customer care hotline किंवा ticket system उपलब्ध नाही. Booking, parcel किंवा driver संबंधी तक्रार असल्यास तुमचा RideSmart app चालवणाऱ्या व्यक्ती किंवा संस्थेशी संपर्क करा. Booking details आणि error screenshot जतन करा.",
        "The chatbot cannot contact staff, file a complaint or access your account. For an actual urgent danger, seek local emergency assistance rather than relying on the demo app."
    ),
    "receipt": (
        ["download invoice", "get payment receipt", "where is my bill", "ride invoice pdf", "need a receipt for my trip", "payment bill download", "receipt kashi download karu", "पावती कशी मिळेल"],
        "Open the completed booking in Bookings to see Trip summary, distance, fare and payment status. Downloadable invoices and PDF receipts are not implemented in this demo. Keep a payment test record if you need it, and ask your app operator about receipt requirements.",
        "Bookings मधील completed ride मध्ये Trip summary, अंतर, fare आणि payment status पहा. PDF invoice किंवा receipt download सध्या demo मध्ये उपलब्ध नाही.",
        "If you cannot see the booking, restore any cleared rides and confirm that you are signed in to the correct account."
    ),
    "help": (
        ["hello", "hi", "hey", "help me", "what can you do", "how to use this app", "namaskar", "नमस्कार", "madat kara"],
        "Hello! I can help you use RideSmart, from booking rides and parcels to maps, fare, payments, driver offers and history. Ask a question or choose one of the suggestions below.",
        "नमस्कार! RideSmart मध्ये ride/parcel booking, map, AI fare, payment, driver offer आणि history याबद्दल मी मदत करू शकतो. तुमचा प्रश्न विचारा.",
        "Tell me which screen or feature is causing trouble and what error you see."
    )
}

# Fit word and character n-gram models on the curated examples. Character
# n-grams make common spelling variations and transliterated questions easier.
questions, topics = [], []
for topic, (examples, *_) in HELP.items():
    questions.extend(examples)
    topics.extend([topic] * len(examples))
stop_words = sorted(ENGLISH_STOP_WORDS | {"kasa", "kashi", "karu", "karaychi", "aahe", "ahe", "kay", "kiti", "kaise", "nahi", "hai", "mera", "majha"})
word_model = TfidfVectorizer(ngram_range=(1, 2), analyzer="word", stop_words=stop_words, sublinear_tf=True)
char_model = TfidfVectorizer(ngram_range=(3, 5), analyzer="char_wb", sublinear_tf=True)
word_index = word_model.fit_transform(questions)
char_index = char_model.fit_transform(questions)

FOLLOWUP = re.compile(r"^(?:and then|what next|still not working|it still fails|not working|it is not working|same problem|what should i do now|how|why|more details|pudhe kay|ajun pan nahi|तरी चालत नाही|पुढे काय|फिर भी नहीं|ab kya karu)[?.! ]*$", re.I)
MARATHI = re.compile(r"[\u0900-\u097f]|\b(?:kasa|kashi|karu|karaychi|aahe|ahe|nahi|disat|sapadat|milat|kuthe|kay|chalat|visarlo|dakhavat)\b", re.I)

# Require a recognizable app term before attempting a non-greeting match.
# This prevents general questions from receiving a misleading ride answer.
APP_TERMS = re.compile(r"\b(?:ridesmart|ride|rides|taxi|cab|booking|bookings|book|driver|drivers|parcel|courier|package|delivery|documents|pickup|destination|map|maps|distance|kilometers|eta|route|traffic|gps|location|address|fare|fair|bhade|price|demand|payment|pay|refund|razorpay|paisa|password|login|signin|sign|register|account|approval|approved|403|401|admin|vehicle|car|bike|auto|history|trip|trips|rating|stars|app|website|server|backend|mongodb|fastapi|ml|ai|voice|microphone|speech|offer|offers|counter|cancel|recipient|status|error|page|request|contact|support|invoice|receipt|help|hello|hi|hey|namaskar|madat)\b|[\u0900-\u097f]", re.I)

def unknown_reply(marathi):
    return {"intent": "unknown", "matched": False,
            "reply": ("मला प्रश्न नीट समजला नाही. RideSmart मधील कोणता feature वापरताना समस्या आली आणि कोणता error दिसतो ते सांगा. मी उपलब्ध app features बद्दल मदत करू शकतो."
                      if marathi else "I couldn't confidently match that question to RideSmart's features. Which screen are you using, and what problem or error do you see? I can help with the app, but I cannot access your account, issue refunds, or provide general web answers.")}

def reply_to(text, last_intent=None):
    text = " ".join(text.lower().strip().split())
    marathi = bool(MARATHI.search(text))
    if FOLLOWUP.fullmatch(text) and last_intent in HELP and last_intent != "help":
        # The troubleshooting steps are in English, like the application's labels.
        return {"intent": last_intent, "reply": HELP[last_intent][3],
                "matched": True}
    text = re.sub(r"\bai fair\b", "ai fare", text)
    if not APP_TERMS.search(text):
        return unknown_reply(marathi)
    # Rank the best example per topic, not the largest class.
    word_scores = cosine_similarity(word_model.transform([text]), word_index)[0]
    char_scores = cosine_similarity(char_model.transform([text]), char_index)[0]
    scores = 0.72 * word_scores + 0.28 * char_scores
    best = defaultdict(float)
    for topic, score in zip(topics, scores):
        best[topic] = max(best[topic], float(score))
    ranked = sorted(best, key=best.get, reverse=True)
    topic = ranked[0]
    # The thresholds reject weak or ambiguous matches; no random answer.
    if best[topic] < 0.26 or (best[topic] < 0.5 and best[topic] - best[ranked[1]] < 0.035):
        return unknown_reply(marathi)
    return {"intent": topic, "matched": True, "reply": HELP[topic][2 if marathi else 1]}
