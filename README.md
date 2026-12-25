# character-interaction
角色互動網頁 · Bill 與 Claire

## 圖檔

網頁載入的是 `assets/*.webp`，同名的 `.png` 是原始檔。換圖後請重新轉檔：

```sh
for f in assets/*.png; do cwebp -q 92 -m 6 "$f" -o "${f%.png}.webp"; done
```

更新 JS 或 CSS 時，記得一起調高 `index.html` 裡的 `?v=` 版本號。
