import test from 'node:test'
import assert from 'node:assert/strict'
import {persistPlannerCache,loadPlannerCache,plannerCacheKey,ingredientCacheBackupKey} from '../src/accountState.js'
const store=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}}
const planner={weeklyMeals:[{day:'Sunday',meal:{id:1,name:'Original',ingredients:['rice'],structured_ingredients:[{quantity:1,item:'rice',unit:'cup',custom:'keep'}]}}],lockedDays:['Sunday'],preferredDinnerCount:7,shoppingList:{Other:[{key:'old',label:'old',userRemoved:true,legacyGroups:[['old']],extra:true}]}}
test('v1 backup is byte-for-byte, account-scoped, and keeps every original planner field',()=>{
  const storage=store(),old=JSON.stringify({version:1,userId:'A',...planner,custom:'keep original'})
  storage.setItem(plannerCacheKey('A'),old)
  const owner={userId:'A',generation:1}
  assert.equal(persistPlannerCache(storage,owner,owner,loadPlannerCache(storage,'A')),true)
  assert.equal(storage.getItem(ingredientCacheBackupKey('A')),old)
  assert.equal(JSON.parse(storage.getItem(plannerCacheKey('A'))).ingredientModelVersion,2)
  assert.deepEqual(loadPlannerCache(storage,'A'),planner)
  assert.equal(storage.getItem(ingredientCacheBackupKey('B')),null)
  assert.equal(persistPlannerCache(storage,owner,owner,planner),true)
  assert.equal(storage.getItem(ingredientCacheBackupKey('A')),old)
})
test('failed or unverifiable backup never overwrites the prior plan',()=>{
  for(const silent of [false,true]){
    const storage=store(),old=JSON.stringify({version:1,userId:'A',...planner});storage.setItem(plannerCacheKey('A'),old)
    const set=storage.setItem;storage.setItem=(k,v)=>{if(k===ingredientCacheBackupKey('A')){if(silent)return;throw Error('quota')}set(k,v)}
    const owner={userId:'A',generation:1}
    assert.equal(persistPlannerCache(storage,owner,owner,{...planner,weeklyMeals:[]}),false)
    assert.equal(storage.getItem(plannerCacheKey('A')),old)
  }
})
test('invalid caches are ignored without destruction or overwrite; stale owners cannot write backups',()=>{
  const storage=store(),owner={userId:'A',generation:1}
  storage.setItem(plannerCacheKey('A'),'{unreadable')
  assert.deepEqual(loadPlannerCache(storage,'A'),{weeklyMeals:[],shoppingList:{},lockedDays:[]})
  assert.equal(persistPlannerCache(storage,owner,owner,planner),false)
  assert.equal(storage.getItem(plannerCacheKey('A')),'{unreadable')
  assert.equal(persistPlannerCache(storage,owner,{userId:'B',generation:2},planner),false)
  assert.equal(storage.getItem(ingredientCacheBackupKey('A')),null)
})
test('a future ingredient cache version is not silently downgraded',()=>{
  const storage=store(),owner={userId:'A',generation:1},raw=JSON.stringify({version:1,userId:'A',...planner,ingredientModelVersion:3})
  storage.setItem(plannerCacheKey('A'),raw)
  assert.equal(persistPlannerCache(storage,owner,owner,planner),false)
  assert.equal(storage.getItem(plannerCacheKey('A')),raw)
})
