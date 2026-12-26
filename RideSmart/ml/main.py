"""Small, reproducible ML models for RideSmart's educational demo."""
from fastapi import FastAPI
from pydantic import BaseModel, Field
from typing import Literal
import numpy as np
import pandas as pd
from sklearn.linear_model import LinearRegression
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.model_selection import train_test_split
from sklearn.metrics import r2_score, mean_absolute_error
from support_bot import reply_to

app = FastAPI(title="RideSmart AI Models")

# Synthetic records, not historical ride data or live traffic.
rng = np.random.default_rng(42)
n = 3000
data = pd.DataFrame({
    'distance': rng.uniform(.1, 500, n),
    'hour': rng.integers(0, 24, n),
    'weekday': rng.integers(0, 7, n),
    'vehicle_code': rng.integers(0, 3, n)
})
data['duration'] = data.distance * rng.uniform(1.2, 3.0, n)
data['rush'] = data.hour.between(7, 10) | data.hour.between(17, 20)
data['weekend'] = data.weekday >= 5
data['fare'] = 30 + (7 + 4*data.vehicle_code)*data.distance + .45*data.duration + 22*data.rush + rng.normal(0, 6, n)
data['demand'] = 16 + 48*data.rush + 10*data.weekend + 5*(data.vehicle_code==2) + rng.normal(0, 4, n)

data['vehicle_distance'] = data.distance * data.vehicle_code
fare_features = ['distance', 'duration', 'rush', 'vehicle_distance']
demand_features = ['hour', 'weekday', 'vehicle_code']
a, b, c, d = train_test_split(data[fare_features], data.fare, random_state=42, test_size=.2)
fare_model = LinearRegression().fit(a, c)
fare_r2 = float(r2_score(d, fare_model.predict(b)))
fare_mae = float(mean_absolute_error(d, fare_model.predict(b)))
a, b, c, d = train_test_split(data[demand_features], data.demand, random_state=42, test_size=.2)
# XGBoost is preferred. A scikit-learn model keeps the demo usable if the
# optional native XGBoost runtime fails to import on Windows.
try:
    from xgboost import XGBRegressor
    demand_model = XGBRegressor(n_estimators=60, max_depth=3, n_jobs=1, random_state=42).fit(a,c)
    demand_algorithm = 'XGBoost'
except (ImportError, OSError, ValueError) as error:
    print('XGBoost unavailable; using scikit-learn Gradient Boosting:', error)
    demand_model = GradientBoostingRegressor(n_estimators=60, max_depth=3, random_state=42).fit(a,c)
    demand_algorithm = 'scikit-learn Gradient Boosting (XGBoost fallback)'
demand_mae = float(mean_absolute_error(d, demand_model.predict(b)))


class Trip(BaseModel):
    distance:float=Field(gt=0,le=10000)
    duration:float|None=Field(default=None,gt=0,le=100000)
    hour:int=Field(ge=0,le=23)
    weekday:int=Field(default=0,ge=0,le=6)
    vehicle:Literal['Bike','Auto','Car']='Car'

class Message(BaseModel):
    text:str=Field(min_length=1,max_length=1000)
    last_intent:str|None=Field(default=None,max_length=40)

def vehicle_code(vehicle):
    return {'Bike':0,'Auto':1,'Car':2}[vehicle]

@app.get('/health')
def health():
    return {'status':'ready','fare':'Linear Regression','demand':demand_algorithm,'training':'synthetic'}

@app.post('/fare')
def fare(t:Trip):
    row=pd.DataFrame([{'distance':t.distance,'duration':t.duration or t.distance*2,
                      'rush':7<=t.hour<=10 or 17<=t.hour<=20,'vehicle_distance':t.distance*vehicle_code(t.vehicle)}],columns=fare_features)
    value=max(25,float(fare_model.predict(row)[0]))
    return {'fare':round(value,2),'r2':fare_r2,'mae':fare_mae,'algorithm':'Linear Regression',
            'training':'synthetic','extrapolation':t.distance>500}

@app.post('/demand')
def demand(t:Trip):
    row=pd.DataFrame([{'hour':t.hour,'weekday':t.weekday,'vehicle_code':vehicle_code(t.vehicle)}],columns=demand_features)
    count=round(max(0,float(demand_model.predict(row)[0])))
    return {'estimated_requests':count,'level':'High' if count>=50 else 'Moderate' if count>=25 else 'Low',
            'algorithm':demand_algorithm,'mae':demand_mae,'training':'synthetic'}

@app.post('/support')
def support(m:Message):
    return reply_to(m.text, m.last_intent)

# Ride conversation suggestions use a separate, tiny NLP retrieval model.
from chat_assist import suggest_replies

class ChatAssistMessage(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    role: Literal['rider','driver'] = 'rider'

@app.post('/chat-assist')
def chat_assist(message: ChatAssistMessage):
    return suggest_replies(message.text, message.role)

# Fare comparisons reuse the existing trained Linear Regression model.
from vehicle_recommendation import VehicleTrip, eligible_vehicles, recommend, training_metrics

@app.post('/recommend-vehicle')
def recommend_vehicle(t:VehicleTrip):
    quotes = {v:fare(Trip(distance=t.distance, duration=t.duration, hour=t.hour,
                         weekday=t.weekday, vehicle=v)) for v in eligible_vehicles(t.passengers)}
    return recommend(t, quotes)

@app.get('/vehicle-model-info')
def vehicle_model_info():
    return {'algorithm':'Decision Tree Classifier', 'training':'synthetic preference policy',
            **training_metrics}
