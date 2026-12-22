import unittest,sys,pathlib
from unittest.mock import patch
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
import server,assemble
B={'id':1342,'title':'Pride and Prejudice','authors':[{'name':'Austen, Jane'}],'languages':['en'],'copyright':False,'formats':{'application/epub+zip':'https://www.gutenberg.org/ebooks/1342.epub.images'}}
class Tests(unittest.TestCase):
 def test_search(self):
  with patch.object(server,'fetch_json',return_value={'results':[B,{**B,'copyright':True}]}):
   self.assertEqual(len(server.search('Pride','en','epub')['books']),1)
   self.assertEqual(server.search('Pride','en','pdf')['books'],[])
 def test_book(self):
  server.public_book.cache_clear()
  with patch.object(server,'fetch_json',return_value=B):self.assertTrue(server.public_book('1342','epub').startswith('https://www.gutenberg.org/'))
  server.public_book.cache_clear()
  with patch.object(server,'fetch_json',return_value={**B,'formats':{'application/epub+zip':'https://evil.example/book'}}):
   with self.assertRaises(ValueError):server.public_book('1342','epub')
 def test_rpc(self):
  self.assertEqual(server.rpc({'id':1,'method':'tools/list'})['result']['tools'][0]['name'],'search_books')
  self.assertIsNone(server.rpc({'method':'notifications/initialized'}))
 def test_patch(self):
  self.assertIn('import_file',assemble.patch("export const READER_TOOL_SCHEMAS = [\n    ['import_text', async (params = {}) => {"))
  with self.assertRaises(RuntimeError):assemble.patch('changed')
if __name__=='__main__':unittest.main()
