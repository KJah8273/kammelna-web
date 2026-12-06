mergeInto(LibraryManager.library, {
  KammelnaNativeReady: function () {
    var capability = {online: true, wallpaper: true, stateAck: true, version: 1};
    window.KammelnaNativeCapabilities = capability;
    if (window.KammelnaOnline && typeof window.KammelnaOnline.onNativeReady === 'function') {
      window.KammelnaOnline.onNativeReady(capability);
    }
  },
  KammelnaSendAction: function (pointer) {
    var actionId = UTF8ToString(pointer);
    if (!window.KammelnaOnline || typeof window.KammelnaOnline.onAction !== 'function') return 0;
    try {
      return window.KammelnaOnline.onAction(actionId) === false ? 0 : 1;
    } catch (error) {
      console.error('Kammelna online bridge action failed:', error);
      return 0;
    }
  },
  KammelnaOpenLobby: function () {
    if (window.KammelnaOnline && typeof window.KammelnaOnline.onHome === 'function') {
      window.KammelnaOnline.onHome();
    }
  },
  KammelnaOpenChat: function () {
    if (window.KammelnaOnline && typeof window.KammelnaOnline.onChat === 'function') {
      window.KammelnaOnline.onChat();
    } else if (window.KammelnaOnline && typeof window.KammelnaOnline.onHome === 'function') {
      window.KammelnaOnline.onHome();
    }
  },
  KammelnaOnlineStateApplied: function (pointer, matchPointer, version) {
    if (window.KammelnaOnline && typeof window.KammelnaOnline.onStateApplied === 'function') {
      window.KammelnaOnline.onStateApplied({roomCode: UTF8ToString(pointer), matchId: UTF8ToString(matchPointer), version: version});
    }
  },
  KammelnaOnlineViewRejected: function (pointer) {
    if (window.KammelnaOnline && typeof window.KammelnaOnline.onViewRejected === 'function') {
      window.KammelnaOnline.onViewRejected(UTF8ToString(pointer));
    }
  }
});
