# Jenkins Mainframe

A full-screen page that shows Jenkins at work, made for the TV in the office: what is planned, what waits and why, what
runs where, and what it uses.

> **This is a demo with invented builds.** It is not a Jenkins plugin yet and does not talk to a Jenkins.

![Planned, waiting and running builds, connected to the systems they use](docs/normal.png)

- **Planned:** the next scheduled builds
- **Waiting:** the longest first, with the reason. A dashed line leads to the build that has the lock.
- **Running:** every executor with its build, stage and progress
- **Using:** the systems the current stages talk to

With many nodes, each gets one line, and the rest of the queue is counted per folder:

![76 executors on 20 nodes](docs/busy.png)

## Try it

Download `mainframe.html` from the [latest release](https://github.com/Borsty/jenkins-mainframe/releases/latest) and open
it in a browser. It is a single file and needs no server.

Or build it yourself with Node.js 24 or newer:

```sh
npm install
npm run build
```

The file is then in `dist/`.

| Key | URL parameter | |
|---|---|---|
| `L` | `?load=quiet`, `normal`, `busy` | how much the invented Jenkins has to do |
| `E` | `?effects=off` | fewer effects and ten pictures a second, for slow devices |
| `F` | | full screen |

Effects are off from the start if the system asks for reduced motion.

## License

[MIT](LICENSE)
