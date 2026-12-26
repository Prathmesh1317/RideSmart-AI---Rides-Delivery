"""Small, explainable NLP retrieval model for suggested ride-chat replies.
The examples below are authored demo phrases, not real chat data.
"""
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

# Match the closest example using multilingual character n-grams.
EXAMPLES = [
    ("I will arrive in five minutes", "arrival"),
    ("I am almost there reaching in 2 minutes", "arrival"),
    ("मी पाच मिनिटांत येतो", "arrival"),
    ("मैं पाँच मिनट में पहुँचूँगा", "arrival"),
    ("Where are you? I cannot find the pickup", "location"),
    ("Please share your location or landmark", "location"),
    ("तुम्ही कुठे आहात पिकअप कुठे आहे", "location"),
    ("आप कहाँ हैं पिकअप स्थान बताएं", "location"),
    ("I am waiting near the main gate", "waiting"),
    ("I am at the entrance waiting for you", "waiting"),
    ("मी गेटजवळ थांबलो आहे", "waiting"),
    ("मैं गेट के पास इंतजार कर रहा हूँ", "waiting"),
    ("Traffic is heavy the road is blocked", "delay"),
    ("I am delayed because of traffic", "delay"),
    ("ट्रॅफिकमुळे उशीर होईल", "delay"),
    ("ट्रैफिक के कारण देर होगी", "delay"),
    ("I have arrived at your pickup", "here"),
    ("I reached the location I am here", "here"),
    ("मी पोहोचलो आहे", "here"),
    ("मैं पहुँच गया हूँ", "here"),
]
REPLIES = {
    "rider": {
        "arrival": ["Okay, I'll wait.", "I'm at the pickup point.", "Let me know when you arrive."],
        "location": ["I'll share the pickup location.", "I'm near the main entrance.", "Please check the map."],
        "waiting": ["I'm coming to the pickup point.", "Please wait a moment.", "Thank you."],
        "delay": ["Thanks for the update.", "Please let me know your estimated arrival.", "I'll wait at the pickup."],
        "here": ["I'm coming now.", "Where are you parked?", "I'm near the entrance."],
    },
    "driver": {
        "arrival": ["Okay, I will wait at the pickup.", "Please message when ready.", "Thank you."],
        "location": ["I'm checking the map.", "Please share a nearby landmark.", "I'll reach the pickup shortly."],
        "waiting": ["I'm on my way.", "Please stay at the pickup point.", "I'll message when I arrive."],
        "delay": ["Thanks for letting me know.", "Please message when ready.", "I will wait at the pickup."],
        "here": ["I'm at the pickup location.", "Please look for my vehicle.", "I'll check the map."],
    },
}
vectorizer = TfidfVectorizer(analyzer="char", ngram_range=(2, 4))
training_vectors = vectorizer.fit_transform([text for text, _ in EXAMPLES])

def suggest_replies(text: str, role: str):
    scores = cosine_similarity(vectorizer.transform([text]), training_vectors)[0]
    best = int(scores.argmax())
    if scores[best] < 0.12:
        return {"replies": [], "algorithm": "TF-IDF cosine similarity"}
    intent = EXAMPLES[best][1]
    return {"replies": REPLIES[role][intent], "algorithm": "TF-IDF cosine similarity"}
