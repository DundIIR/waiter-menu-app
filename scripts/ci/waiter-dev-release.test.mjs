import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { checkClaims, checkedImage, compatible, context, request, requestEndpoint, rollForward, spec } from './waiter-dev-release.mjs'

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
function revision(dig,n) {
  const {imageSpec,...v}=spec(dig)
  return {...v,id:String(n).padStart(20,'b'),status:'ACTIVE',image:{...imageSpec,imageDigest:dig}}
}
test('checks resource, metadata, runtime secret pins and rejects additional runtime env',()=>{
  const ok=revision(old,1)
  assert.equal(compatible(ok),old)
  for(const patch of [{secrets:[]},{metadataOptions:{}},{image:{...ok.image,environment:{...ok.image.environment,DIRECT_URL:'forbidden'}}},
    {containerId:'arbitrary'},{serviceAccountId:'arbitrary'},{provisionPolicy:{minInstances:'1'}},{logOptions:{disabled:false}}]) {
    assert.throws(()=>compatible({...ok,...patch}))
  }
})
function scenario({breakSmoke=false,newer=false,ambiguous=false,stale=false}={}) {
  let current=revision(old,1), checks=0; const written=[]
  return {written,ops:{
    active: async()=>current, verifyOld:async()=>{}, head:async()=>{if(stale)throw Error('stale')},
    activate:async d=>{written.push(d); if(ambiguous)throw Error('outcome-unknown'); current=revision(d,written.length+1); return current.id},
    smoke:async()=>{if(++checks===2 && breakSmoke){if(newer)current=revision(next,9); throw Error('smoke')}}}}
}
test('known active digest is a no-op; healthy release mutates once',async()=>{
  const {ops,written}=scenario()
  assert.equal(await rollForward(old,ops),'already-active-and-healthy'); assert.deepEqual(written,[])
  assert.equal(await rollForward(next,ops),'deployed-and-healthy'); assert.deepEqual(written,[next])
})
test('new failed candidate is restored by previous healthy pinned image only',async()=>{
  const {ops,written}=scenario({breakSmoke:true})
  await assert.rejects(rollForward(next,ops),/prior-image-restored/); assert.deepEqual(written,[next,old])
})
test('no rollback over a newer revision; indeterminate submission is never retried',async()=>{
  for(const [flags,msg] of [[{breakSmoke:true,newer:true},/reconciliation/],[{ambiguous:true},/outcome-unknown/]]) {
    const {ops,written}=scenario(flags); await assert.rejects(rollForward(next,ops),msg);assert.deepEqual(written,[next])
  }
})
test('superseded push cannot deploy',async()=>{
  const {ops,written}=scenario({stale:true}); await assert.rejects(rollForward(next,ops),/stale/);assert.deepEqual(written,[])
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
  await assert.rejects(rollForward(next,ops),/prior-image-restored/)
  assert.equal(headReads,1);assert.deepEqual(written,[next,old])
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

const deployApi='https://serverless-containers.api.cloud.yandex.net/containers/v1/revisions:deploy'
const correlation='e38e71c3-adc6-4584-98a4-b0f103d55f61'
const denialPrefix='candidate/yandex-serverless-containers-api/revision-deploy: http-403'
const providerError=(details,headers={},code=7)=>new Response(JSON.stringify({
  code, message:'Bearer something only the provider may see https://internal.example/secret', details
}),{status:403,headers:{'content-type':'application/json',...headers}})
const errorInfo = 'type.googleapis.com/google.rpc.ErrorInfo'
const requestInfo = 'type.googleapis.com/google.rpc.RequestInfo'
test('only exact YSC revision POST 403 can expose a validated request id and mapped diagnostics',async()=>{
  const rsp=providerError([
    {'@type':errorInfo,reason:'IAM_PERMISSION_DENIED',domain:'never-log-this.example',metadata:{resourceType:'iam.serviceAccount',resourceId:'never-log-this-resource'}},
    {'@type':requestInfo, requestId:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'}
  ],{'x-request-id':correlation,'x-token':'never-log-this-token'})
  await assert.rejects(request(deployApi,{method:'POST'},'revision-deploy','candidate',async()=>rsp),
    {message:denialPrefix + ' [grpc=7, reason=iam-permission-denied, resource-type=service-account, request-id=' + correlation + ']'})
  const reconstructed=providerError([{'@type':requestInfo,requestId:correlation},
    {'@type':errorInfo,reason:'SENSITIVE_UNKNOWN_DETAIL',metadata:{resourceType:'arbitrary-secret'}}],
  {'x-request-id':'opaque-name-or-secret-ignored'})
  await assert.rejects(request(deployApi,{method:'POST'},'revision-deploy','candidate',async()=>reconstructed),
    {message:denialPrefix + ' [grpc=7, request-id=' + correlation + ']'})
})
test('unallowlisted payload, forged request id and non-deploy status never enter diagnostics',async()=>{
  const unknown=providerError([{'@type':requestInfo,requestId:correlation + '\n'},
    {'@type':errorInfo,reason:'::error::not-a-known-reason',metadata:{resourceType:'unknown'}}],{},777)
  await assert.rejects(request(deployApi,{method:'POST'},'revision-deploy','candidate',async()=>unknown),{message:denialPrefix})
  const unreadable=(status)=>({ok:false,status,get body(){assert.fail('error body inspected')},get headers(){assert.fail('error headers inspected')}})
  await assert.rejects(request(deployApi,{method:'GET'},'revision-deploy','candidate',async()=>unreadable(403)),{message:denialPrefix})
  await assert.rejects(request(deployApi,{method:'POST'},'revision-deploy','candidate',async()=>unreadable(500)),
    {message:'candidate/yandex-serverless-containers-api/revision-deploy: http-500'})
})
test('oversize 403 stream is cancelled without reading or reflecting whole payload',async()=>{
  let cancelled=false
  const stream=new ReadableStream({
    start(c){ c.enqueue(new Uint8Array(16*1024+1)); },
    cancel(){ cancelled=true }
  })
  const rsp=new Response(stream,{status:403,headers:{'content-type':'application/json','x-request-id':correlation}})
  await assert.rejects(request(deployApi,{method:'POST'},'revision-deploy','candidate',async()=>rsp),
    {message:denialPrefix + ' [request-id=' + correlation + ']'})
  assert.equal(cancelled,true)
})
