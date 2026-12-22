import unittest, hashlib, io, zipfile
from unittest.mock import patch
import attachment_inbox as a
import server
class InboxTests(unittest.TestCase):
 def setUp(self):
  a.DEVICES.clear();a.JOBS.clear()
  self.key='a'*64;self.code=a.key_code(self.key)
  a.register(self.key)
  self.file={'file_id':'file_test123','file_name':'test.txt','mime_type':'text/plain','download_url':'https://files.oaiusercontent.com/fixture'}
 def test_flow(self):
  with patch.object(a,'download',return_value=b'original test file'):
   job=a.submit(self.code,self.file)
   self.assertEqual(job['status'],'queued')
   self.assertEqual(job,a.submit(self.code,self.file))
  self.assertEqual(a.queue(self.key)['files'][0]['id'],job['id'])
  self.assertEqual(a.content(self.key,job['id'])[0],b'original test file')
  self.assertEqual(a.ack(self.key,job['id'],True)['status'],'imported')
  self.assertEqual(a.status(self.code,job['id'])['status'],'imported')
  self.assertNotIn('data',a.JOBS[job['id']])
 def test_isolation(self):
  with patch.object(a,'download',return_value=b'test'):
   job=a.submit(self.code,self.file)
  other='b'*64;a.register(other)
  with self.assertRaises(ValueError):a.content(other,job['id'])
  with self.assertRaises(ValueError):a.queue(self.code)
  self.assertEqual(a.status(a.key_code(other),job['id'])['status'],'unknown_or_expired')
  a.revoke(self.key);self.assertEqual(a.status(self.code,job['id'])['status'],'unknown_or_expired')
 def test_validation(self):
  for u in ['http://files.openai.com/x','https://files.openai.com.evil.test/x','https://127.0.0.1/x','https://evil.test/x']:
   self.assertFalse(a.allowed_url(u))
  self.assertTrue(a.allowed_url('https://files.oaiusercontent.com/file'))
  with self.assertRaises(ValueError):a.validate(b'not a pdf','pdf')
  with self.assertRaises(ValueError):a.validate(b'not a zip','epub')
 def test_file_schema(self):
  r=server.rpc({'id':1,'method':'tools/list'})
  t=next(t for t in r['result']['tools'] if t['name']=='import_book')
  self.assertEqual(t['_meta']['openai/fileParams'],['file'])
  self.assertEqual(set(t['inputSchema']['properties']['file']['properties']),{'file_id','download_url','mime_type','file_name'})
if __name__=='__main__':unittest.main()
