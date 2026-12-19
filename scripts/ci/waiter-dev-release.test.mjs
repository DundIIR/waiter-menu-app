import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { checkClaims, checkedImage, compatible, context, request, requestEndpoint, rollback, rollForward, spec } from './waiter-dev-release.mjs'

const sha = '9'.repeat(40), old = 'sha256:' + 'd'.repeat(64), next = 'sha256:' + 'a'.repeat(64)
const push = { GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'DundIIR/waiter-menu-app',GITHUB_REPOSITORY_ID:'1303114442',
  GITHUB_REPOSITORY_OWNER_ID:'101698239',GITHUB_SHA:sha,WAITER_DEPLOY_SHA:sha,GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/dev'}
test('only the exact dev push, checkout, immutable repo and owner IDs pass',()=>{
  assert.equal(context(push,'publish',sha).sha,sha)
  for(const [key,value] of Object.entries({GITHUB_EVENT_NAME:'pull_request', GITHUB_REF:'refs/heads/main',
    GITHUB_REPOSITORY_ID:'5',GITHUB_REPOSITORY_OWNER_ID:'9',WAITER_DEPLOY_SHA:'0'.repeat(40)})) {
    assert.throws(()=>context({...push,[key]:value},'deploy',sha))
  }
  assert.throws(()=>context(push,'deploy','1'.repeat(40)))
})
test('environment-bound tokens are not interchangeable',()=>{
  const ctx=context(push,'deploy',sha), aud='https://github.com/DundIIR/waiter-menu-app/actions/waiter-dev'; const c={
    iss:'https://token.actions.githubusercontent.com',aud,event_name:'push',ref:push.GITHUB_REF,sha,
    repository:push.GITHUB_REPOSITORY,repository_id:push.GITHUB_REPOSITORY_ID,repository_owner_id:push.GITHUB_REPOSITORY_OWNER_ID,
    environment:'waiter-dev',sub:'repo:DundIIR@101698239/waiter-menu-app@1303114442:environment:waiter-dev',nbf:0,exp:100}
  checkClaims(c,aud,ctx,10)
  assert.throws(()=>checkClaims(c,aud,context(push,'migrate',sha),10))
  for(const [k,v] of Object.entries({sub:'repo:DundIIR/waiter-menu-app:environment:waiter-dev',exp:9,ref:'refs/heads/master',iss:'other',aud:'other',repository_id:'9'})) {
    assert.throws(()=>checkClaims({...c,[k]:v},aud,ctx,10))
  }
})
// Synthetic placeholders only. Tests never inspect GitHub secrets or a real YSC revision.
const values = {NEXTAUTH_SECRET:'fixture-a',POSTGRES_URL:'postgresql://test:test@pooled.db.prisma.io:5432/postgres?sslmode=require&sslaccept=strict'}
const rotated = {...values,NEXTAUTH_SECRET:'fixture-b'}
function revision(dig,n,credentials=values) {
  const {imageSpec,...v}=spec(dig,credentials)
  return {...v,id:String(n).padStart(20,'b'),status:'ACTIVE',image:{...imageSpec,imageDigest:dig}}
}
test('candidate has exact environment and no Lockbox; reject unexpected references, destinations or config',()=>{
  const ok=revision(old,1)
  assert.equal(compatible(ok,values),old)
  assert.equal(Object.hasOwn(ok,'secrets'),false)
  for(const patch of [{secrets:[{}]},{secrets:'bad'},{metadataOptions:{}},{image:{...ok.image,environment:{...ok.image.environment,DIRECT_URL:'forbidden'}}},
    {containerId:'arbitrary'},{serviceAccountId:'arbitrary'},{provisionPolicy:{minInstances:'1'}},{logOptions:{disabled:false}}]) {
    assert.throws(()=>compatible({...ok,...patch},values))
  }
  assert.throws(()=>compatible(ok,rotated))
  for (const bad of [values.POSTGRES_URL.replace('pooled.',''), values.POSTGRES_URL.replace('require','disable'), 'malformed-test-value']) {
    assert.throws(()=>spec(old,{...values,POSTGRES_URL:bad}), /runtime-database/)
  }
  assert.throws(()=>spec(old,{}),/invalid-runtime-secret/)
})
test('a baseline with missing runtime values or secret references cannot be used for rollback',async()=>{
  for (const patch of [
    {secrets:[{key:'POSTGRES_URL'}]},
    {image:{...revision(old,1).image,environment:{}}}
  ]) {
    const {ops,written}=scenario({prior:{...revision(old,1),...patch}})
    await assert.rejects(rollForward(next,ops,values),/unexpected-secret-references|missing-or-invalid-runtime-secret/)
    assert.deepEqual(written,[])
  }
})
function scenario({breakSmoke=false,newer=false,ambiguous=false,stale=false,prior=revision(old,1),badCandidate=false}={}) {
  let current=prior, checks=0; const written=[]
  return {written,ops:{
    active: async()=>current, verifyOld:async()=>{}, head:async()=>{if(stale)throw Error('stale')},
    activate:async (d,v)=>{written.push(d); if(ambiguous)throw Error('outcome-unknown'); current=revision(d,written.length+1,badCandidate?values:v); return current.id},
    rollback:async id=>{assert.equal(id,prior.id);written.push('restore:'+id);current=prior},
    smoke:async()=>{if(++checks===2 && breakSmoke){if(newer)current=revision(next,9); throw Error('smoke')}}}}
}
test('known active digest AND exact runtime values are required for a no-op',async()=>{
  for (const [digest,creds,baseline,expected,writes] of [
    [old,values,revision(old,1),'already-active-and-healthy',[]],[next,values,revision(old,1),'deployed-and-healthy',[next]],
    [old,rotated,revision(old,1),'deployed-and-healthy',[old]]]) {
    const {ops,written}=scenario({prior:baseline})
    assert.equal(await rollForward(digest,ops,creds),expected);assert.deepEqual(written,writes)
  }
})
test('failed candidates restore the exact previous direct-env revision, even on same-image credential rotation',async()=>{
  for (const [digest,flags] of [[old,{breakSmoke:true}],[next,{badCandidate:true}]]) {
    const prior=revision(old,1)
    const {ops,written}=scenario({...flags,prior})
    await assert.rejects(rollForward(digest,ops,rotated),/prior-image-restored/)
    assert.deepEqual(written,[digest,'restore:'+prior.id])
  }
})
test('no rollback over a newer revision; indeterminate submission is never retried',async()=>{
  for(const [flags,msg] of [[{breakSmoke:true,newer:true},/reconciliation/],[{ambiguous:true},/outcome-unknown/]]) {
    const {ops,written}=scenario(flags); await assert.rejects(rollForward(next,ops,values),msg);assert.deepEqual(written,[next])
  }
})
test('superseded push cannot deploy',async()=>{
  const {ops,written}=scenario({stale:true}); await assert.rejects(rollForward(next,ops,values),/stale/);assert.deepEqual(written,[])
})
test('OIDC request bearer never goes to suffix impostors, insecure schemes or arbitrary ports',()=>{
  const domain='pipelines.actions.githubusercontent.com'
  assert.equal(requestEndpoint('https://' + domain + ':443/token').hostname,domain)
  assert.equal(requestEndpoint('https://regional.actions.githubusercontent.com/token').protocol,'https:')
  for(const name of ['http://' + domain, 'https://' + domain + ':8443','https://' + domain + '.example.org',
    'https://evilactions.githubusercontent.com','https://actions.githubusercontent.com','https://login:pw@' + domain,
    'https://example.net/' + domain,'https://pipelines.actions.githubusercontent.com@external.example']) {
    assert.throws(()=>requestEndpoint(name),/unexpected-oidc-host/)
  }
})
test('a later push alone cannot strand the same broken serving revision',async()=>{
  const {ops,written}=scenario({breakSmoke:true})
  let headReads=0; ops.head=async()=>{if(++headReads>1)throw Error('newer git head')}
  await assert.rejects(rollForward(next,ops,values),/prior-image-restored/)
  assert.equal(headReads,1);assert.deepEqual(written,[next,'restore:'+revision(old,1).id])
})
test('OCI: binds SHA label and linux/amd64 config blob digest to the unmodified manifest bytes',()=>{
  const digest = b => 'sha256:' + createHash('sha256').update(b).digest('hex')
  const config = Buffer.from(JSON.stringify({os:'linux',architecture:'amd64',config:{Labels:{'org.opencontainers.image.revision':sha}}}))
  const manifest = Buffer.from(JSON.stringify({schemaVersion:2,mediaType:'application/vnd.oci.image.manifest.v1+json',
    config:{digest:digest(config)},layers:[{digest:next,mediaType:'application/vnd.oci.image.layer.v1.tar+gzip'}]}) + '\n')
  assert.deepEqual(checkedImage(manifest,config,sha),{digest:digest(manifest),sha})
  assert.throws(()=>checkedImage(manifest,config,'1'.repeat(40)),/label-or-platform/)
  assert.throws(()=>checkedImage(manifest,Buffer.concat([config,Buffer.from('\n')]),sha),/config-digest-mismatch/)
  assert.throws(()=>checkedImage(Buffer.from('{"schemaVersion":2,"manifests":[]}'),config,sha),/single-oci/)
})

test('HTTP diagnostics report only fixed phase, domain category, route category and status',async()=>{
  const fakeUrl='https://cloud.example/secret-id?token=fake-request-token'
  await assert.rejects(request(fakeUrl,{headers:{Authorization:'Bearer fake-authorization'}},'revision-deploy','candidate',async (seen, options)=>{
    assert.equal(seen,fakeUrl)
    assert.equal(options.redirect,'error')
    return {
      ok:false,status:403,
      get body() { throw new Error('redacted-response') },
      get headers() { throw new Error('redacted-headers') }
    }
  }), {message:'candidate/yandex-serverless-containers-api/revision-deploy: http-403'})
  await assert.rejects(request(fakeUrl,{},'operation-get','rollback',async()=>{
    throw new Error('wrapped fake-request-token')
  }), {message:'rollback/yandex-operation-api/operation-get: transport-error'})
  await assert.rejects(request(fakeUrl,{},'catalog-html','baseline',async()=>new Response('private response body',{status:403})),
    {message:'baseline/waiter-dev-public-https/catalog-html: http-403'})
})
test('unrecognized diagnostic labels are rejected before reaching transport',async()=>{
  await assert.rejects(request('https://cloud.example',{},'arbitrary-query','release',async()=>{
    assert.fail('transport was invoked')
  }), {message:'invalid-request-label'})
})

test('native rollback posts only the exact prior ID and waits for Container, not Revision, response',async t=>{
  const target='bbavg8ffs3t0nlqk65r7', prior=revision(old,1).id, op='a'.repeat(20)
  let calls=0
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(++calls===1) {
      assert.equal(url,'https://serverless-containers.api.cloud.yandex.net/containers/v1/containers/'+target+':rollback')
      assert.equal(options.method,'POST')
      assert.deepEqual(JSON.parse(options.body),{revisionId:prior})
      return Response.json({id:op})
    }
    assert.equal(url,'https://operation.api.cloud.yandex.net/operations/'+op)
    return Response.json({id:op,done:true,response:{id:target,folderId:'b1greb4ettllmbmv3no4'}})
  })
  await rollback('fixture-token-only',prior);assert.equal(calls,2)
})
test('deploy and rollback never inspect provider error payload, headers or correlated IDs',async()=>{
  const root='https://serverless-containers.api.cloud.yandex.net/containers/v1'
  for(const [path,route,phase] of [['/revisions:deploy','revision-deploy','candidate'],['/containers/bbavg8ffs3t0nlqk65r7:rollback','revision-rollback','rollback']]) {
    const unreadable={ok:false,status:403,get headers(){throw Error('unexpected-header-read')},get body(){throw Error('unexpected-body-read')}}
    await assert.rejects(request(root+path,{method:'POST'},route,phase,async()=>unreadable),
      {message:phase+'/yandex-serverless-containers-api/'+route+': http-403'})
  }
})
