from playwright.sync_api import sync_playwright
import os
import tempfile
from pathlib import Path
root=Path(tempfile.gettempdir()) / 'ridesmart-theme-check'
root.mkdir(exist_ok=True)
def api(route):
    req=route.request
    headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,content-type'}
    if req.method=='OPTIONS':
        route.fulfill(status=204,headers=headers);return
    path=req.url.split('/api/')[1]
    data=req.post_data_json if req.method=='POST' else {}
    if path=='login':
        role=data['email'].split('@')[0]
        out={'token':'demo','role':role,'name':role.title(),'id':'a'}
    elif path=='users':out=[{'_id':'1','name':'Driver','role':'driver','approved':False}]
    elif path=='rides':out=[]
    elif path=='ml/health':out={'status':'ready'}
    else:out={}
    route.fulfill(json=out,headers=headers)
def check_width(page):
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), f'Overflow at {page.viewport_size}'
def check_images(page):
    page.locator('img').first.wait_for()
    page.wait_for_function("Array.from(document.images).filter(i=>i.src.includes('/images/')).every(i=>i.complete && i.naturalWidth>0)")
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('BROWSER_EXECUTABLE') or None,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1440,'height':1000})
    errs=[];page.on('pageerror',lambda e:errs.append(str(e)))
    page.route('http://localhost:4000/api/**',api)
    page.route('**/socket.io/**',lambda r:r.abort())
    page.route('https://tile.openstreetmap.org/**',lambda r:r.abort())
    page.goto('http://127.0.0.1:5173')
    check_images(page);check_width(page);page.screenshot(path=str(root/'login.png'),full_page=True)
    assert page.locator('.app-shell').evaluate("(el)=>getComputedStyle(el).backgroundColor")=='rgb(243, 238, 232)'
    primary=page.get_by_role('button',name='Sign in',exact=True)
    assert primary.evaluate("(el)=>getComputedStyle(el).backgroundColor")=='rgb(255, 104, 69)'
    for role,heading in [('Customer','Where to today?'),('Driver','Ready for the road?'),('Admin','Command Center'),('Vendor','Send with confidence.'),('Corporate','Manage your journeys.')]:
        page.get_by_role('button',name=role,exact=True).click()
        primary.click()
        page.get_by_role('heading',name=heading,exact=True).wait_for()
        check_images(page);check_width(page)
        if role=='Customer':
            page.screenshot(path=str(root/'rider.png'),full_page=True)
            page.get_by_role('button',name='Parcel delivery Send a package').click()
            page.get_by_text('Recipient name',exact=True).wait_for()
            page.get_by_role('button',name='Taxi rides Book a cab').click()
            page.get_by_role('button',name='Switch to dark theme').click()
            assert page.locator('.darkmode').count()==1
            page.get_by_role('button',name='Switch to light theme').click()
        if role=='Admin': page.get_by_role('button',name='User approvals').click();page.get_by_text('Driver',exact=True).first.wait_for();page.screenshot(path=str(root/'admin.png'),full_page=True)
        page.get_by_role('button',name='Logout').click()
        primary.wait_for()
    page.set_viewport_size({'width':390,'height':844})
    check_images(page);check_width(page);page.screenshot(path=str(root/'mobile-login.png'),full_page=True)
    page.get_by_role('button',name='Customer',exact=True).click()
    primary.click();page.get_by_role('heading',name='Where to today?').wait_for();check_width(page);check_images(page)
    page.screenshot(path=str(root/'mobile-rider.png'),full_page=True)
    assert not errs,errs
    browser.close()
    print('Theme browser tests passed: exact colors, assets, 5 roles, parcel toggle, dark theme, mobile layout.')
