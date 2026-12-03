"""Use only the existing guarded localhost stack and synthetic accounts.
No Edge Function, scraping request or provider key is used.
"""
import json,subprocess
from ingredient_persistence import guard,request,ROOT,OUT,BASE

def run():
    guard()
    state=json.loads((OUT/'local-synthetic-accounts.json').read_text())
    assert state['url']==BASE
    key=state['anon'];users=state['users']
    for user in users:
        assert user['email'].endswith('@example.invalid')
        code,session=request('/auth/v1/token?grant_type=password',key,body={'email':user['email'],'password':user['password']},method='POST')
        assert code==200;user['token']=session['access_token']
    a,b=users
    fixtures=json.loads(subprocess.check_output(['node','tests/local/import_payloads.mjs','payloads'],cwd=ROOT,text=True))
    records=[]
    for fixture in fixtures:
        for name in fixture['pantry']:
            code,rows=request('/rest/v1/pantry_items?user_id=eq.'+a['id']+'&item_name=eq.'+name.replace(' ','%20'),key,a['token'])
            assert code==200
            if not rows:
                code,_=request('/rest/v1/pantry_items',key,a['token'],{'user_id':a['id'],'item_name':name},'POST');assert code==201
        payload={**fixture['payload'],'user_id':a['id']}
        code,rows=request('/rest/v1/recipes',key,a['token'],payload,'POST','return=representation');assert code==201 and len(rows)==1
        record_id=rows[0]['id']
        code,readback=request('/rest/v1/recipes?id=eq.'+str(record_id),key,a['token']);assert code==200 and len(readback)==1
        for field in ['ingredients','structured_ingredients','instructions','image_url']:assert readback[0][field]==payload[field]
        code,foreign=request('/rest/v1/recipes?id=eq.'+str(record_id),key,b['token']);assert code==200 and foreign==[]
        code,foreign=request('/rest/v1/recipes?id=eq.'+str(record_id),key,b['token'],{'name':'Unauthorized'},'PATCH','return=representation');assert code==200 and foreign==[]
        code,foreign=request('/rest/v1/recipes?id=eq.'+str(record_id),key,b['token'],method='DELETE',prefer='return=representation');assert code==200 and foreign==[]
        code,pantry=request('/rest/v1/pantry_items?user_id=eq.'+a['id'],key,a['token']);assert code==200
        records.append({'case':fixture['case'],'recipe':readback[0],'pantry':[p['item_name'] for p in pantry]})
    def analyze():
        result=subprocess.run(['node','tests/local/import_payloads.mjs','analyze'],cwd=ROOT,text=True,input=json.dumps(records),capture_output=True)
        assert result.returncode==0,'Local ingredient round-trip analysis failed: '+result.stderr
        return json.loads(result.stdout)
    initial=analyze()
    for result in initial:
        assert result['checkKey']
        code,_=request('/rest/v1/checked_shopping_items',key,a['token'],{'user_id':a['id'],'item_name':result['checkKey']},'POST');assert code==201
    code,checked=request('/rest/v1/checked_shopping_items?user_id=eq.'+a['id'],key,a['token']);assert code==200
    for record in records:record['checked']=[c['item_name'] for c in checked]
    final=analyze()
    report={'scope':'Synthetic payloads, real localhost Auth/PostgREST writes and reads, shared model after load. Actual frontend import/save/planning handlers covered separately by App regression tests. No retrieval/provider calls.','results':final}
    (OUT/'import-roundtrip-results.json').write_text(json.dumps(report,indent=2))
    print(json.dumps(report))
if __name__=='__main__':run()
