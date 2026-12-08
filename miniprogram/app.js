App({
  globalData: {
    zoneWebUrl: 'https://your-zone-domain.example.com/',
    wxUid: ''
  },
  onLaunch() {
    if (wx.cloud) {
      wx.cloud.init({ traceUser: true });
    }
    wx.login({
      success: res => {
        if (!res.code) return;
        if (wx.cloud) {
          wx.cloud.callFunction({
            name: 'zoneAuth',
            data: { code: res.code },
            success: r => {
              this.globalData.wxUid = r?.result?.openid || '';
            }
          });
        }
      }
    });
  }
});
