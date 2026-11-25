# Third-party notices

Kiro Familiars includes software derived from the projects listed below. Their licences apply to those parts.

## Abyssal Garden

- Project: Abyssal Garden, a procedural underwater world, <https://github.com/Noniv/abyssal-garden>
- Author: Maksymilian Dendura
- Licence: MIT (full text below)
- Used in: the Abyssal Garden wait-time game, `src/webview/games/abyssal/`.

Kiro Manor is the maintainer's earlier project, in which the port was made, and this repository imported the dive from it unchanged (commit 480355f). Kiro Manor's dive is a port of Abyssal Garden from WebGPU to WebGL2: the world layout, the procedural generators and meshes (seabed, kelp, rocks, sponges, coral, ship, whale tail, mantas, fish), the shaders (WGSL translated to GLSL ES 3.00), the camera, the collision and the soundscape are derived from its source. The port changes the rendering backend, runs inside a VS Code webview (cooperative world building, a 30 fps / 1080p budget, drag-to-look), and adds a daily treasure hunt. Every ported file carries a header naming the original.

```
MIT License

Copyright (c) 2026 Maksymilian Dendura

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
