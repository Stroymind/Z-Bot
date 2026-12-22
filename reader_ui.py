"""ChatGPT native MCP app view for the existing Zone Reader."""
import hashlib
BASE="https://zone-books-v2.onrender.com"
URI="ui://zone-books/reader-v1.html"
MIME="text/html;profile=mcp-app"
WIDGET_ORIGIN="https://mcp-endpoint-"+hashlib.sha256((BASE+"/mcp").encode()).hexdigest()[:32]+".web-sandbox.oaiusercontent.com"
LEGACY_ORIGIN="https://zone-books-v2-onrender-com.web-sandbox.oaiusercontent.com"
ANCESTORS="frame-ancestors 'self' https://chatgpt.com "+WIDGET_ORIGIN+" "+LEGACY_ORIGIN
RESOURCE={"uri":URI,"name":"Zone Reader","description":"Original Z-Bot reading workspace","mimeType":MIME}
TOOL={"name":"open_reader","title":"Open Zone Reader","description":"Open the original Z-Bot library directly as a fullscreen ChatGPT app, not as an external browser link.","inputSchema":{"type":"object","properties":{},"additionalProperties":False},"annotations":{"readOnlyHint":True,"destructiveHint":False,"openWorldHint":False,"idempotentHint":True},"_meta":{"ui":{"resourceUri":URI},"openai/outputTemplate":URI}}
HTML="""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#fff}iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block}</style></head><body><iframe src="https://zone-books-v2.onrender.com/zone/?reader=1&amp;embed=1" title="Zone Reader" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads"></iframe><script>
const id=1;
window.addEventListener("message",event=>{
 if(event.source!==window.parent||event.data?.jsonrpc!=="2.0"||event.data?.id!==id||!event.data.result)return;
 window.parent.postMessage({jsonrpc:"2.0",method:"ui/notifications/initialized"},"*");
});
window.parent.postMessage({jsonrpc:"2.0",id,method:"ui/initialize",params:{protocolVersion:"2026-01-26",appInfo:{name:"Zone Reader",version:"1.0.0"},appCapabilities:{availableDisplayModes:["fullscreen"]}}},"*");
</script></body></html>"""
def resource():
    return {"contents":[{"uri":URI,"mimeType":MIME,"text":HTML,"_meta":{"ui":{"domain":BASE,"prefersBorder":False,"csp":{"frameDomains":[BASE]}},"openai/ui":{"availableDisplayModes":["fullscreen"],"preferredDisplayMode":"fullscreen"},"openai/widgetDescription":"The original Zone Reader, with its own library and reading controls."}}]}
