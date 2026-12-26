from playwright.sync_api import sync_playwright
import os
pickup={'label':'Pune Railway Station','lat':18.528,'lng':73.874}
dest={'label':'Swargate, Pune','lat':18.501,'lng':73.859}
calls=[]
def api(route):
    req=route.request
    if req.method=='OPTIONS':
        route.fulfill(status=204,headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,content-type'});return
    path=req.url.split('/api/')[1]
    data=req.post_data_json if req.method=='POST' else {}
    calls.append((path,data))
    responses={'login':{'token':'demo','role':'rider','name':'Rider','id':'a'},'ml/health':{'status':'ready'},'ml/fare':{'fare':133.39,'algorithm':'Linear Regression'},'ml/demand':{'estimated_requests':69,'level':'High','algorithm':'XGBoost'},'rides':[]}
    if path=='maps/search': out=[pickup] if 'Railway' in data['query'] else [dest]
    elif path=='maps/route':out={'id':'route-123','pickup':data['pickup'],'destination':data['destination'],'distanceKm':6.5,'durationMinutes':17,'coordinates':[[pickup['lat'],pickup['lng']],[dest['lat'],dest['lng']]]}
    elif path=='rides' and req.method=='POST':out={'_id':'booking'}
    else:out=responses[path]
    route.fulfill(json=out,headers={'access-control-allow-origin':'*'})
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('BROWSER_EXECUTABLE') or None,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1440,'height':950})
    page.route('http://localhost:4000/api/**',api)
    page.route('**/socket.io/**',lambda r:r.abort())
    page.route('https://tile.openstreetmap.org/**',lambda r:r.abort())
    page.goto('http://127.0.0.1:5173')
    page.get_by_role('button',name='Sign in',exact=True).click()
    page.get_by_placeholder('e.g. Pune Railway Station').fill('Pune Railway Station')
    page.get_by_role('button',name='Search',exact=True).nth(0).click()
    page.get_by_role('button',name='Pune Railway Station',exact=True).click()
    page.get_by_placeholder('e.g. Swargate, Pune').fill('Swargate, Pune')
    page.get_by_role('button',name='Search',exact=True).nth(1).click()
    page.get_by_role('button',name='Swargate, Pune',exact=True).click()
    page.get_by_text('6.5 km',exact=True).wait_for()
    assert page.get_by_placeholder('Calculated from route').nth(0).input_value()=='6.5'
    assert page.get_by_placeholder('Calculated from route').nth(1).input_value()=='17 min'
    page.get_by_text('₹133.39',exact=True).wait_for()
    page.get_by_text('High',exact=True).wait_for()
    assert page.get_by_placeholder('AI fare / your offer').input_value()=='133.39'
    page.get_by_role('button',name='Book ride',exact=True).click()
    page.get_by_text('Booking submitted. Waiting for driver offers.').wait_for()
    assert any(path=='rides' and d.get('routeId')=='route-123' for path,d in calls)
    assert any(path=='ml/fare' and d.get('routeId')=='route-123' for path,d in calls)
    assert any(path=='ml/demand' and d.get('routeId')=='route-123' for path,d in calls)
    page.get_by_placeholder('e.g. Swargate, Pune').fill('Different destination')
    assert page.get_by_placeholder('Calculated from route').nth(0).input_value()==''
    assert page.get_by_role('button',name='Book ride',exact=True).is_disabled()
    browser.close()
    print('Browser workflow passed: login mock, select both addresses, auto distance and time, ML, booking, reset stale route.')
