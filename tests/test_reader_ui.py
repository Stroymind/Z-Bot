import unittest
import server
import reader_ui as ui

class ReaderUITests(unittest.TestCase):
    def call(self,method,params={}):
        return server.rpc({"jsonrpc":"2.0","id":1,"method":method,"params":params})["result"]
    def test_native_ui(self):
        self.assertIn("resources",self.call("initialize")["capabilities"])
        tool=next(t for t in self.call("tools/list")["tools"] if t["name"]=="open_reader")
        self.assertEqual(tool["_meta"]["ui"]["resourceUri"],ui.URI)
        self.assertEqual(self.call("resources/list")["resources"][0]["uri"],ui.URI)
        r=self.call("resources/read",{"uri":ui.URI})["contents"][0]
        self.assertEqual(r["mimeType"],"text/html;profile=mcp-app")
        self.assertEqual(r["_meta"]["openai/ui"]["availableDisplayModes"],["fullscreen"])
        self.assertEqual(r["_meta"]["ui"]["csp"]["frameDomains"],[ui.BASE])
        self.assertIn("embed=1",r["text"])
        self.assertNotIn("requestFullscreen",r["text"])
        self.assertFalse(self.call("tools/call",{"name":"open_reader","arguments":{}})["isError"])
    def test_ancestors(self):
        self.assertIn(ui.WIDGET_ORIGIN,ui.ANCESTORS)
        self.assertIn("https://chatgpt.com",ui.ANCESTORS)
        self.assertNotIn("*",ui.ANCESTORS)
