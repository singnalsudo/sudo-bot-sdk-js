import test from 'node:test';
import assert from 'node:assert/strict';
import {Hashmail,HashmailError} from './hashmail.mjs';

const initData = new URLSearchParams({auth_date:'1',user:JSON.stringify({id:'ignored',hashmail_email_proof:'abc.def.ghi'}),hash:'legacy'}).toString();

test('SDK sends only the platform proof; no user supplied email or ID',async()=>{
  const original=globalThis.fetch;
  try {
    globalThis.fetch=async (url,options)=>{
      assert.equal(url,'https://hashmail.ai/auth/sudo/email');
      assert.deepEqual(JSON.parse(options.body),{proof:'abc.def.ghi'});
      assert.equal(options.credentials,'omit');
      assert.equal(options.redirect,'error');
      return Response.json({email:'test@example.test'});
    };
    assert.deepEqual(await Hashmail.getEmail({initData}),{email:'test@example.test'});
  } finally { globalThis.fetch=original; }
});
test('SDK reports permission, expired launches and throttling',async()=>{
  const original=globalThis.fetch;
  try {
    for (const [status, code] of [[403,'consent_required'],[401,'invalid_launch'],[429,'rate_limited']]) {
      globalThis.fetch=async()=>Response.json({code},{status});
      await assert.rejects(Hashmail.getEmail({initData}),error=>error instanceof HashmailError && error.code===code);
    }
    globalThis.fetch=()=>assert.fail('Unverified launches must never cause a request');
    await assert.rejects(Hashmail.getEmail({initData:'user=%7B%22id%22%3A1%7D'}),error=>error.code==='invalid_launch');
  } finally { globalThis.fetch=original; }
});
