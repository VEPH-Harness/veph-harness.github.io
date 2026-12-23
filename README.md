# VEPH: A Verification-Guided Harness for Evolving Policy Ensembles toward Compositional Generalization

在仓库根目录运行：

```bash
python3 -m http.server 8000 --bind 127.0.0.1 --directory site
```

打开 <http://127.0.0.1:8000/>。页面不需要构建，也不调用模型或机器人后端。

- [子目标交接](http://127.0.0.1:8000/#handoff-demo)：交互示意与仿真录像，比较只检查抓取与预检插入净空时的执行过程。
- [纯 Coder 演示](http://127.0.0.1:8000/#coder-demo)：两种初始摆位下的闭环重规划。
- [挂杯对照](http://127.0.0.1:8000/#coder-vla-comparison)：纯 Coder 与 VLA-Coder Mixer。视频初始条件不完全相同，仅用于展示执行过程，不用于比较成功率或速度。

独立页面由 `resume/site/harness-agent.html` 迁入，只包含项目页直接引用的素材，不包含简历页或简历文件。部署静态页面时只发布 `site/`；对外发布前请复核研究计划和演示素材的披露权限。
