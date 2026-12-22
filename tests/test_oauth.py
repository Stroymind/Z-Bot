import unittest, hashlib, os
from unittest.mock import patch
import zone_oauth as o
import attachment_inbox as a
import server
class OAuthTests(unittest.TestCase):
 def setUp(self):
  self.env=patch.dict(os.environ,{'ZONE_OAUTH_SIGNING_KEY':'f'*64});self.env.start();self.addCleanup(self.env.stop)
  for b in (o.REQUESTS,o.CODES,o.USED,a.DEVICES,a.JOBS):b.clear()
  self.client=o.register({'redirect_uris':[o.REDIRECT],'token_endpoint_auth_method':'none'})['client_id']
  self.verifier='v'*64
  self.params={'client_id':self.client,'redirect_uri':o.REDIRECT,'response_type':'code','state':'state1','code_challenge_method':'S256','code_challenge':o.b64(hashlib.sha256(self.verifier.encode()).digest()),'resource':o.RESOURCE,'scope':o.SCOPE}
 def grant(self):
  from urllib.parse import urlsplit,parse_qs
  url=o.consent(o.start(self.params),'a'*64,True)
  q=parse_qs(urlsplit(url).query);self.assertEqual(q['iss'],[o.BASE])
  return {'grant_type':'authorization_code','client_id':self.client,'redirect_uri':o.REDIRECT,'code':q['code'][0],'code_verifier':self.verifier,'resource':o.RESOURCE}
 def test_oauth(self):
  grant=self.grant();t=o.token(grant)
  self.assertEqual(o.access('Bearer '+t['access_token']),a.key_code('a'*64))
  with self.assertRaises(ValueError):o.token(grant)
  r={'grant_type':'refresh_token','client_id':self.client,'refresh_token':t['refresh_token'],'resource':o.RESOURCE}
  self.assertIn('access_token',o.token(r))
  with self.assertRaises(ValueError):o.token(r)
 def test_bad_pkce_and_redirect(self):
  with self.assertRaises(ValueError):o.start(dict(self.params,redirect_uri='https://evil.invalid'))
  g=self.grant()
  with self.assertRaises(ValueError):o.token(dict(g,code_verifier='x'*64))
  with self.assertRaises(ValueError):o.access('Bearer bogus')
 def test_mcp_no_code(self):
  tools=server.rpc({'id':1,'method':'tools/list'})['result']['tools']
  tool=next(x for x in tools if x['name']=='import_book')
  self.assertEqual(tool['inputSchema']['required'],['file'])
  req={'id':2,'method':'tools/call','params':{'name':'import_book','arguments':{'file':{}}}}
  self.assertTrue(server.rpc(req)['result']['isError'])
  with patch.object(a,'call',return_value={'status':'queued'}) as m:
   self.assertFalse(server.rpc(req,device=a.key_code('a'*64))['result']['isError'])
   self.assertEqual(m.call_args.args[2],a.key_code('a'*64))
if __name__=='__main__':unittest.main()
