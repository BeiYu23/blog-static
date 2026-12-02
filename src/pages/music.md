---
layout: ../layouts/PageLayout.astro
title: "歌单"
description: "在听的歌（播放器暂未启用）"
---

<!-- 启用步骤见 config/site.yaml 的 bgm 段：把 bgm.enabled 改成 true，
     填 metingApi（Meting API 服务地址）与 audio（歌单分组 + 网易云/QQ 音乐歌单链接），
     再把 navigation 里的「歌单」菜单项取消注释；正文里原来的 media audio 段落照原样写回即可。 -->

这个页面暂时是空的。

播放器依赖一个 Meting API 服务地址（把网易云 / QQ 音乐的歌单转成可播放的音频流）。在服务跑起来之前，这里不放任何歌单，也不加载任何第三方播放器。

等服务上线，会在这里放一些写代码时在听的东西。

如果你现在点进来，可以从导航栏去「文章」看看笔记，或者去「关于」了解这个站是怎么搭的。
