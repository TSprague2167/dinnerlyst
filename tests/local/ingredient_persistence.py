"""Real local Auth/PostgREST/RLS tests; never accepts a remote URL or credentials.
Run with DINNERLYST_LOCAL_INGREDIENT_TESTS=1. Docker/CLI must already be installed.
Fixture policies reproduce the documented 2026-11-13 policy semantics, not a
verified current-production schema dump. No importer/quota tables are touched.
"""
import json,os,secrets,subprocess,urllib.request,urllib.error
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
LOCAL=Path('/Users/tawneyknavel/Desktop/dinnerlyst/dinnerlyst')
OUT=ROOT.parent/'ingredient-taxonomy-audit'
DOCKER=['/Applications/Docker.app/Contents/Resources/bin/docker','--host','unix:///Users/tawneyknavel/.docker/run/docker.sock']
CONTAINER='supabase_db_dinnerlyst-import-quota-local'
BASE='http://127.0.0.1:54321'

def sql(query):
    result=subprocess.run(DOCKER+['exec','-i',CONTAINER,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],input=query,text=True,capture_output=True)
    if result.returncode:raise RuntimeError('Local fixture SQL failed; inspect locally without printing credentials')
    return result.stdout.strip()

def guard():
    assert os.environ.get('DINNERLYST_LOCAL_INGREDIENT_TESTS')=='1','Explicit local test opt-in required'
    assert 'project_id = "dinnerlyst-import-quota-local"' in (LOCAL/'supabase/config.toml').read_text()
    assert not (LOCAL/'supabase/.temp/project-ref').exists(),'Refusing linked project'
    for name in [CONTAINER,'supabase_kong_dinnerlyst-import-quota-local']:
        info=json.loads(subprocess.check_output(DOCKER+['inspect',name]))[0]
        assert info['Name']=='/'+name
        assert info['State']['Running']
        for bindings in info['NetworkSettings']['Ports'].values():
            assert all(b['HostIp'] in ['127.0.0.1','::1'] for b in bindings or []),'Non-local port binding'

def request(path,key,token=None,body=None,method='GET',prefer=None):
    assert path.startswith('/') and '://' not in path
    headers={'apikey':key,'Content-Type':'application/json'}
    if token:headers['Authorization']='Bearer '+token
    if prefer:headers['Prefer']=prefer
    req=urllib.request.Request(BASE+path,data=json.dumps(body).encode() if body is not None else None,method=method,headers=headers)
    try:
        with urllib.request.urlopen(req,timeout=15) as res:
            raw=res.read();return res.status,json.loads(raw) if raw else None
    except urllib.error.HTTPError as error:
        return error.code,None

def run():
    guard();OUT.mkdir(exist_ok=True)
    existing=sql("SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename IN ('recipes','pantry_items','checked_shopping_items','user_preferences');")
    if existing=='0':sql((ROOT/'tests/local/ingredient_fixture.sql').read_text())
    else:assert existing=='4' and sql("SELECT obj_description('public.recipes'::regclass);")=='DINNERLYST_SYNTHETIC_INGREDIENT_FIXTURE_V1','Refusing existing application tables'
    env={k:os.environ[k] for k in ['HOME','USER','LOGNAME','PATH','TMPDIR','LANG'] if k in os.environ}
    env['DOCKER_HOST']='unix:///Users/tawneyknavel/.docker/run/docker.sock'
    status=subprocess.run(['npx','--offline','supabase@3.1.0','status','--workdir',str(LOCAL),'-o','json','--agent','no'],env=env,text=True,capture_output=True,check=True)
    local=json.loads(status.stdout);assert local['API_URL']==BASE
    key=local['ANON_KEY'] # local public key only; never output it
    users=[]
    for label in ['A','B']:
        email='ingredient-'+label.lower()+'-'+secrets.token_hex(5)+'@example.invalid';password=secrets.token_urlsafe(24)
        code,payload=request('/auth/v1/signup',key,body={'email':email,'password':password},method='POST')
        assert code==200 and payload.get('access_token'),'Synthetic local signup failed'
        users.append({'label':label,'id':payload['user']['id'],'email':email,'password':password,'token':payload['access_token'],'refresh':payload['refresh_token']})
    shared_id=sql("INSERT INTO public.recipes(name,is_starter,ingredients,instructions) VALUES ('Synthetic Shared Ingredient Supper',true,'1 pint cherry tomatoes, 2 cups rice, 2 cloves garlic, 1 cup warm water','Cook the synthetic ingredients.') RETURNING id;").splitlines()[0]
    results=[]
    def passed(name):results.append({'test':name,'status':'PASS'})
    passed('Local ordinary-account signup A and B')
    for user in users:
        code,payload=request('/auth/v1/token?grant_type=password',key,body={'email':user['email'],'password':user['password']},method='POST')
        assert code==200;user['token']=payload['access_token'];user['refresh']=payload['refresh_token']
        code,payload=request('/auth/v1/token?grant_type=refresh_token',key,body={'refresh_token':user['refresh']},method='POST')
        assert code==200 and payload['user']['id']==user['id'];user['token']=payload['access_token'];user['refresh']=payload['refresh_token']
    passed('Real login and session refresh retain each owner')
    tables={'recipes':lambda u:{'user_id':u['id'],'name':'Synthetic ingredient fixture '+u['label'],'ingredients':'1 cup rice, 2 cloves garlic','structured_ingredients':[]},'pantry_items':lambda u:{'user_id':u['id'],'item_name':'garlic'},'checked_shopping_items':lambda u:{'user_id':u['id'],'item_name':'shopping:v1:["rice","cup","1"]'},'user_preferences':lambda u:{'user_id':u['id'],'household_size':2,'diet_preferences':[],'allergies':[]}}
    ids={}
    for table,make in tables.items():
        for u in users:
            code,rows=request('/rest/v1/'+table,key,u['token'],make(u),'POST','return=representation')
            assert code==201 and len(rows)==1;ids[(table,u['label'])]=rows[0]['id']
            code,rows=request('/rest/v1/'+table+'?select=*&user_id=eq.'+u['id'],key,u['token'])
            assert code==200 and len(rows)==1 and rows[0]['user_id']==u['id']
        passed(table+': own write and fresh-request read persist')
        for a,b in [(users[0],users[1]),(users[1],users[0])]:
            row_id=ids[(table,b['label'])]
            code,rows=request('/rest/v1/'+table+'?select=*&id=eq.'+str(row_id),key,a['token']);assert code==200 and rows==[]
            body=make(b);code,_=request('/rest/v1/'+table,key,a['token'],body,'POST');assert code in [401,403]
            patch={'name':'Unauthorized'} if table=='recipes' else {'household_size':99} if table=='user_preferences' else {'item_name':'Unauthorized'}
            code,rows=request('/rest/v1/'+table+'?id=eq.'+str(row_id),key,a['token'],patch,'PATCH','return=representation');assert code==200 and rows==[]
            code,rows=request('/rest/v1/'+table+'?id=eq.'+str(row_id),key,a['token'],method='DELETE',prefer='return=representation');assert code==200 and rows==[]
            code,rows=request('/rest/v1/'+table+'?id=eq.'+str(row_id),key,b['token']);assert code==200 and len(rows)==1 and rows[0]['user_id']==b['id']
        passed(table+': A/B read, spoofed insert, update and delete attacks denied')
        code,rows=request('/rest/v1/'+table+'?select=*',key);assert code==200 and rows==[]
        code,_=request('/rest/v1/'+table,key,body=make(users[0]),method='POST');assert code in [401,403]
        passed(table+': anonymous reads/writes denied')
    for user in users:
        code,rows=request('/rest/v1/recipes?id=eq.'+shared_id,key,user['token']);assert code==200 and len(rows)==1 and rows[0]['user_id'] is None
        code,_=request('/rest/v1/recipes',key,user['token'],{'user_id':None,'name':'Unauthorized shared write'},'POST');assert code in [401,403]
        code,rows=request('/rest/v1/recipes?id=eq.'+shared_id,key,user['token'],{'name':'Unauthorized shared edit'},'PATCH','return=representation');assert code==200 and rows==[]
        code,rows=request('/rest/v1/recipes?id=eq.'+shared_id,key,user['token'],method='DELETE',prefer='return=representation');assert code==200 and rows==[]
    passed('Both owners can read shared recipes but cannot insert/edit/delete shared records')
    for user in users:
        for table in ['pantry_items','checked_shopping_items']:
            code,rows=request('/rest/v1/'+table+'?id=eq.'+str(ids[(table,user['label'])]),key,user['token'],method='DELETE',prefer='return=representation');assert code==200 and len(rows)==1
            code,rows=request('/rest/v1/'+table+'?id=eq.'+str(ids[(table,user['label'])]),key,user['token']);assert code==200 and rows==[]
        code,_=request('/auth/v1/logout',key,user['token'],method='POST');assert code in [200,204]
    passed('Own Pantry/check removal persists; real logout succeeds')
    # Retain only synthetic local account credentials for local browser testing.
    state={'url':BASE,'anon':key,'users':[{k:v for k,v in u.items() if k in ['label','id','email','password']} for u in users]}
    state_path=OUT/'local-synthetic-accounts.json'
    fd=os.open(state_path,os.O_CREAT|os.O_TRUNC|os.O_WRONLY,0o600)
    with os.fdopen(fd,'w')as f:json.dump(state,f)
    report={'scope':'Existing localhost stack, synthetic accounts and fixture policy semantics only. Not a current-production RLS audit.','results':results}
    (OUT/'local-persistence-results.json').write_text(json.dumps(report,indent=2))
    print(json.dumps(report))
if __name__=='__main__':run()
