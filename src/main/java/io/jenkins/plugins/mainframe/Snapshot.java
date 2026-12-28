package io.jenkins.plugins.mainframe;

import java.util.List;

/** What the page shows at one moment, already reduced to what its viewer may see. The page knows it as {@code model.ts}. */
record Snapshot(
        long now,
        List<Planned> planned,
        List<Waiting> waiting,
        List<BuildNode> nodes,
        List<Target> targets,
        List<Event> events,
        int viewers) {

    record Planned(String job, long at) {}

    record Waiting(String id, String job, int number, long since, String kind, String reason, List<String> blockedBy) {}

    /** @param starting not online yet, but Jenkins is connecting to it */
    record BuildNode(String name, String label, boolean online, boolean starting, List<Running> executors) {}

    record Running(
            String id,
            String job,
            int number,
            String stage,
            long started,
            long estimated,
            List<String> uses,
            int viewers) {}

    record Target(String id, String kind, String name) {}

    record Event(long id, long at, String kind, String build, String text) {}
}
