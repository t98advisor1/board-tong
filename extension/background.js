// 보드통 확장 프로그램: 툴바 아이콘을 누르면 확장 안에 들어 있는 판서 보드를 새 탭으로 엽니다.
// 판서 보드의 모든 코드는 확장 패키지 안에 있으며, 외부에서 코드를 불러오지 않습니다.
chrome.action.onClicked.addListener(function () {
  chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
});

// 처음 설치했을 때 한 번 판서 보드를 열어 바로 쓸 수 있게 합니다.
chrome.runtime.onInstalled.addListener(function (details) {
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
  }
});
