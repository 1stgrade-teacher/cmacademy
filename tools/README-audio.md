# 강의 오디오(mp3) 관리 방법

강의 mp3는 용량이 커서 **Cloudflare R2**(버킷 `cm-audio`)에 보관합니다. 사이트(Vercel)는 mp3 요청이 오면
입장 코드를 확인한 뒤 R2로 넘겨 줍니다(`middleware.js`). 그래서 **HTML은 예전 그대로** `1_audio/1.mp3` 같은
상대 경로를 쓰면 됩니다.

## 새 강의를 만들 때
1. 평소처럼 HTML과 오디오 폴더(`..._audio/1.mp3` …)를 만듭니다.
2. mp3를 R2에 올립니다. (저장소 어디서든 실행, 로컬 파일은 지워지지 않음)
   ```powershell
   .\tools\upload-audio.ps1 -Folder "구문\새강의폴더"     # 폴더 하나만 (빠름)
   .\tools\upload-audio.ps1                               # 저장소 전체
   .\tools\upload-audio.ps1 -DryRun                       # 올리지 않고 확인만
   ```
3. HTML 등 mp3 외 파일만 커밋·push 합니다. (`*.mp3`는 `.gitignore`로 git에서 제외됨)

## 준비물 (PC마다 한 번)
- rclone (`C:\rclone\rclone.exe`) 과 `r2` 원격 설정 (`rclone config`, Cloudflare R2 API 토큰 필요)
- `tools\.r2-prefix` 파일: R2 안의 비밀 접두사. **공개 저장소이므로 git에 올리면 안 됩니다.** (`.gitignore` 처리됨)
  새 PC에서는 이 파일을 직접 복사해 와야 합니다.

## 주의
- 로컬 mp3 원본은 git에 없으므로 **외장하드 등에 따로 백업**하세요. (R2도 사본이 됩니다)
- Vercel 환경변수 `R2_AUDIO_BASE`(접두사 포함 주소), `R2_AUDIO_SCOPE`(`/` = 전체 적용)로 켜고 끕니다.
