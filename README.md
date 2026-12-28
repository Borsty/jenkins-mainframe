# Mainframe Plugin for Jenkins

A full-screen page that shows Jenkins at work, made for the TV in the office: what is planned, what waits and why, what
runs where, and what it uses.

![Planned, waiting and running builds, connected to the systems they use](docs/normal.png)

Install the plugin and open **Mainframe** in the menu of Jenkins, or `https://your-jenkins/mainframe/`. There is nothing to
configure, and pipelines stay as they are.

- **Waiting:** the longest first, with the reason: no free agent, an approval, or a lock. A dashed line leads to the build
  that has the lock. Below are the next builds by schedule, if there are any.
- **Running:** every executor with its build, stage and progress
- **Using:** what the current steps use: repositories, locks, credentials (only their IDs), registries, Nomad clusters

With many executors the builds become small cells, and the rest of the queue is counted per folder:

![76 executors on 20 nodes](docs/busy.png)

The pictures show invented builds.

## Good to know

- **Only shows, never changes anything.** There are no buttons that start or stop builds.
- **Everybody sees only the jobs they may read.** Other builds appear as "another build". For the TV, a user who may only
  read is enough.
- **Nobody is watched:** the page counts how many pages are open, not who has them open.
- **Little load:** Jenkins is read at most every 1.5 seconds, for all viewers together, and not at all while nobody
  looks. Nothing is stored on disk.
- What a script calls inside of `sh` is not visible. The holder of a lock is only known if a pipeline took it with
  `lock`.

| Key | URL parameter | |
|---|---|---|
| `E` | `?effects=off` | fewer effects and ten pictures a second, for slow devices |
| `F` | | full screen |

Effects are off from the start if the system asks for reduced motion.

## Try it without Jenkins

Download `mainframe.html` from the [latest release](https://github.com/Borsty/jenkins-mainframe/releases/latest) and open
it in a browser: the same page with invented builds. `L` changes how much there is to do.

## Requirements

Jenkins 2.541.3 or newer. Download `mainframe.hpi` from the
[releases](https://github.com/Borsty/jenkins-mainframe/releases) and install it under *Manage Jenkins » Plugins »
Advanced settings*.

## Development

`mvn verify` builds the plugin with its page and runs all tests. For the page alone: `npm ci`, `npm run build`, `npm test`.

## License

[MIT](LICENSE)
