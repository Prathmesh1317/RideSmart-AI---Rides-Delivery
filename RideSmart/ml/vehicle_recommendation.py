"""Decision Tree learns a documented synthetic travel-preference policy.
These are generated examples, NOT actual passenger choices or traffic outcomes.
"""
from itertools import product
from typing import Literal
import pandas as pd
from pydantic import BaseModel, Field
from sklearn.tree import DecisionTreeClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score

CAPACITY = {'Bike': 1, 'Auto': 3, 'Car': 4}
TRAFFIC = {'Unknown': 0, 'Low': 1, 'Medium': 2, 'High': 3}
FEATURES = ['passengers', 'traffic', 'heavy_rain', 'low_budget',
            'long_distance', 'long_duration', 'cheapest_vehicle']

class VehicleTrip(BaseModel):
    passengers: int = Field(ge=1, le=4, strict=True)
    traffic: Literal['Unknown', 'Low', 'Medium', 'High'] = 'Unknown'
    rain: Literal['unknown', 'heavy'] = 'unknown'
    budget: Literal['normal', 'low'] = 'normal'
    distance: float = Field(gt=0, le=10000)
    duration: float = Field(gt=0, le=100000)
    hour: int = Field(ge=0, le=23)
    weekday: int = Field(ge=0, le=6)

def eligible_vehicles(passengers):
    return [v for v, seats in CAPACITY.items() if passengers <= seats]

def policy(passengers, traffic, rain, budget, distance, duration, cheapest):
    # Generate transparent training labels. Capacity, weather and long-trip
    # comfort take priority, followed by price and traffic preferences.
    if passengers == 4 or rain or distance >= 50 or duration >= 75:
        return 'Car'
    if budget:
        return cheapest
    if passengers > 1:
        return 'Auto' if traffic >= 2 else 'Car'
    return 'Bike' if traffic >= 2 else 'Car'

def features(t, cheapest):
    return [t.passengers, TRAFFIC[t.traffic], int(t.rain == 'heavy'),
            int(t.budget == 'low'), int(t.distance >= 50), int(t.duration >= 75),
            list(CAPACITY).index(cheapest)]

def train():
    rows, labels = [], []
    # Cover every capacity/traffic/weather/budget combination plus short and
    # long trips, and vary which eligible vehicle has the cheapest quote.
    for p, traffic, rain, budget, km, minutes in product(
        range(1, 5), range(4), range(2), range(2),
        [1, 8, 20, 49.9, 50, 100, 300],
        [3, 20, 45, 74, 75, 120, 500]
    ):
        for cheapest in eligible_vehicles(p):
            rows.append([p, traffic, rain, budget, int(km>=50), int(minutes>=75), list(CAPACITY).index(cheapest)])
            labels.append(policy(p, traffic, rain, budget, km, minutes, cheapest))
    dataset = pd.DataFrame(rows, columns=FEATURES).assign(label=labels).drop_duplicates()
    X = dataset[FEATURES]
    y = dataset['label']
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=.2, random_state=42, stratify=y)
    model = DecisionTreeClassifier(max_depth=12, random_state=42)
    model.fit(X_train, y_train)
    accuracy = float(accuracy_score(y_test, model.predict(X_test)))
    model.fit(X, y)
    return model, {'records':len(X), 'test_records':len(X_test),
                   'synthetic_test_accuracy':round(accuracy, 4)}

model, training_metrics = train()

def explain(vehicle, t, cheapest):
    if t.passengers == 4:
        return 'Car is the only option with four passenger seats.'
    if vehicle == 'Car' and t.rain == 'heavy':
        return 'Car provides better weather protection in heavy rain.'
    if vehicle == 'Car' and (t.distance >= 50 or t.duration >= 75):
        return 'Car prioritizes comfort for the longer journey.'
    if t.budget == 'low' and vehicle == cheapest:
        return 'This vehicle has the lowest estimated fare among eligible options.'
    if vehicle == 'Bike' and t.traffic in ('Medium', 'High'):
        return 'Bike suits a solo trip in congestion; actual travel time may vary.'
    if vehicle == 'Auto':
        return 'Auto provides enough seats and balances cost and comfort.'
    return 'Car offers suitable seating and comfort for your preferences.'

def recommend(t, fares):
    eligible = eligible_vehicles(t.passengers)
    cheapest = min(eligible, key=lambda v: fares[v]['fare'])
    prediction = model.predict(pd.DataFrame([features(t, cheapest)], columns=FEATURES))[0]
    # Never let a learned prediction bypass the hard capacity rule.
    if prediction not in eligible:
        prediction = policy(t.passengers, TRAFFIC[t.traffic], t.rain == 'heavy',
                            t.budget == 'low', t.distance, t.duration, cheapest)
        source = 'rule-based'
    else:
        source = 'decision-tree'
    return {'vehicle':str(prediction), 'reason':explain(prediction, t, cheapest),
            'source':source, 'fares':fares, 'training':'synthetic',
            'algorithm':'Decision Tree Classifier' if source=='decision-tree' else 'Capacity rule fallback'}
