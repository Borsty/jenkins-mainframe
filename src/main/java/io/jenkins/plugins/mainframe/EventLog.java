package io.jenkins.plugins.mainframe;

import hudson.Extension;
import hudson.ExtensionList;
import hudson.model.Cause;
import hudson.model.Computer;
import hudson.model.Job;
import hudson.model.Queue;
import hudson.model.Result;
import hudson.model.Run;
import hudson.model.TaskListener;
import hudson.model.listeners.RunListener;
import hudson.model.queue.QueueListener;
import hudson.slaves.ComputerListener;
import hudson.slaves.OfflineCause;
import hudson.triggers.SCMTrigger;
import hudson.triggers.TimerTrigger;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;

/** The last things that happened, only in memory. */
@Extension
public class EventLog {
    private static final int KEPT = 60;

    private final Deque<Entry> entries = new ArrayDeque<>();
    // Goes on after a restart of Jenkins, open pages skip what they already know
    private long nextId = System.currentTimeMillis();

    /** @param job whose readers may see it, {@code null} for everybody */
    record Entry(String job, Snapshot.Event event) {}

    static EventLog get() {
        return ExtensionList.lookupSingleton(EventLog.class);
    }

    synchronized List<Entry> entries() {
        return List.copyOf(entries);
    }

    void add(String kind, BuildRef build, String what) {
        add(kind, build.job(), build.id(), build.title() + " " + what);
    }

    private synchronized void add(String kind, String job, String build, String text) {
        entries.add(new Entry(job, new Snapshot.Event(nextId++, System.currentTimeMillis(), kind, build, text)));
        if (entries.size() > KEPT) {
            entries.remove();
        }
    }

    @Extension
    public static class Queued extends QueueListener {
        @Override
        public void onEnterWaiting(Queue.WaitingItem item) {
            if (item.task instanceof Job<?, ?> job) {
                get().add("info", BuildRef.queued(item.getId(), job), "queued" + reason(item.getCauses()));
            }
        }

        /** Never says which person it was. */
        private static String reason(List<Cause> causes) {
            for (Cause cause : causes) {
                if (cause instanceof TimerTrigger.TimerTriggerCause) {
                    return " by schedule";
                } else if (cause instanceof SCMTrigger.SCMTriggerCause) {
                    return " by commit";
                } else if (cause instanceof Cause.UpstreamCause) {
                    return " by another build";
                } else if (cause instanceof Cause.UserIdCause) {
                    return " by hand";
                }
            }
            return "";
        }
    }

    @Extension
    public static class Finished extends RunListener<Run<?, ?>> {
        @Override
        public void onCompleted(Run<?, ?> run, TaskListener listener) {
            Result result = run.getResult();
            BuildRef build = BuildRef.of(run);
            if (result == Result.SUCCESS) {
                Run<?, ?> previous = run.getPreviousCompletedBuild();
                boolean fixed = previous != null
                        && (previous.getResult() == Result.FAILURE || previous.getResult() == Result.UNSTABLE);
                get().add(fixed ? "fixed" : "success", build, fixed ? "is back to green" : "succeeded");
            } else if (result == Result.FAILURE || result == Result.UNSTABLE) {
                get().add("failure", build, result == Result.FAILURE ? "FAILED" : "is UNSTABLE");
            } else {
                get().add("info", build, "was aborted");
            }
        }
    }

    @Extension
    public static class Nodes extends ComputerListener {
        @Override
        public void onOnline(Computer computer, TaskListener listener) {
            get().add("info", null, null, computer.getDisplayName() + " is online");
        }

        @Override
        public void onOffline(Computer computer, OfflineCause cause) {
            get().add("waiting", null, null, computer.getDisplayName() + " went offline");
        }
    }
}
