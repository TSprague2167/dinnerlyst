import test from 'node:test'
import assert from 'node:assert/strict'
import { recoveryContext, recoveryRedirectUrl, recoveryErrorMessage } from '../src/passwordRecovery.js'

test('callback context retains only safe intent, never tokens or raw errors',()=>{
  for(const location of [
    {search:'?auth=recovery',hash:'#access_token=SECRET&refresh_token=SECRET&type=recovery'},
    {search:'?auth=recovery&code=SECRET',hash:''},
    {search:'?auth=recovery',hash:'#error_code=otp_expired&error_description=SECRET'},
    {search:'?error=access_denied&error_description=SECRET',hash:''},
  ]){
    const result=recoveryContext(location)
    assert.equal(result.requested,true)
    assert.deepEqual(Object.keys(result),['requested','error'])
    assert.equal(JSON.stringify(result).includes('SECRET'),false)
  }
  assert.deepEqual(recoveryContext(null),{requested:false,error:false})
  assert.equal(recoveryContext({search:'',hash:'#type=invite'}).requested,false)
})
test('redirects use the same HTTPS origin or local development origin, never a supplied next target',()=>{
  for(const origin of ['https://dinnerlyst.com','https://dinnerlyst.vercel.app','https://example-preview.vercel.app','http://127.0.0.1:5173']){
    assert.equal(recoveryRedirectUrl(origin),origin+'/?auth=recovery')
  }
  assert.equal(recoveryRedirectUrl('https://dinnerlyst.com/?next=https://evil.test'),'https://dinnerlyst.com/?auth=recovery')
  for(const origin of ['javascript:alert(1)','http://evil.test','file:///tmp/test'])assert.throws(()=>recoveryRedirectUrl(origin))
})
test('provider messages and secrets never enter user-facing recovery errors',()=>{
  for(const error of [new Error('SECRET'),{code:'weak_password',message:'SECRET'},{status:429,message:'SECRET'}]){
    assert.equal(recoveryErrorMessage(error).includes('SECRET'),false)
    assert.equal(recoveryErrorMessage(error,true).includes('SECRET'),false)
  }
})
