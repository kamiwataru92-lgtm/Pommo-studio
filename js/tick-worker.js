// 裏のタブでは setInterval が遅くされるため、Worker から1秒ごとに合図を送る
setInterval(() => postMessage(0), 1000);
