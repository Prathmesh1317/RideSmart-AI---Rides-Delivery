import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ml"))
from fastapi.testclient import TestClient
from main import app

class ModelTests(unittest.TestCase):
    def setUp(self):
        self.client=TestClient(app)
    def predict(self, path, **kwargs):
        result=self.client.post(path,json=dict(distance=5,duration=15,hour=18,weekday=0,vehicle="Car")|kwargs)
        self.assertEqual(result.status_code,200,result.text)
        return result.json()
    def test_health(self):
        self.assertEqual(self.client.get('/health').json()['status'],'ready')
    def test_distance_and_vehicle(self):
        short=self.predict('/fare',distance=.3,duration=2)['fare']
        long=self.predict('/fare',distance=50,duration=90)['fare']
        bike=self.predict('/fare',vehicle='Bike')['fare']
        car=self.predict('/fare',vehicle='Car')['fare']
        self.assertGreater(long,short)
        self.assertGreater(car,bike)
        self.assertLess(car,300)
        print("5 km Car:",car,"Bike:",bike,"0.3 km:",short,"50 km:",long)
    def test_demand(self):
        peak=self.predict('/demand',hour=18)
        offpeak=self.predict('/demand',hour=12)
        self.assertGreater(peak['estimated_requests'],offpeak['estimated_requests'])
        print("Peak:",peak,"Off-peak:",offpeak)
    def test_validation(self):
        self.assertEqual(self.client.post('/fare',json={'distance':0,'hour':10}).status_code,422)
    def test_support(self):
        self.assertEqual(self.client.post('/support',json={'text':'book taxi'}).json()['intent'],'ride')

if __name__=='__main__': unittest.main()
