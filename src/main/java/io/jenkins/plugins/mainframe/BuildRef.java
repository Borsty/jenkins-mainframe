package io.jenkins.plugins.mainframe;

import hudson.model.Job;
import hudson.model.Run;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;

/** A build by name, so that nothing keeps the build itself in memory. {@code number} is 0 while it is in the queue. */
record BuildRef(String id, String job, int number) {
    static BuildRef of(Run<?, ?> run) {
        // Its ID in the queue: known before the build has a number
        String id = run.getQueueId() > 0 ? id(run.getQueueId()) : run.getExternalizableId();
        return new BuildRef(id, run.getParent().getFullName(), run.getNumber());
    }

    static BuildRef queued(long queueId, Job<?, ?> job) {
        return new BuildRef(id(queueId), job.getFullName(), 0);
    }

    private static String id(long queueId) {
        return "q" + queueId;
    }

    /** Such as {@code shop/feature/cart #12}. */
    String title() {
        return number > 0 ? name(job) + " #" + number : name(job);
    }

    /** The full name of a job as people write it: branch names are encoded in it. */
    static String name(String fullName) {
        try {
            return URLDecoder.decode(fullName.replace("+", "%2B"), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException e) {
            return fullName; // a job that just has a percent sign in its name
        }
    }
}
