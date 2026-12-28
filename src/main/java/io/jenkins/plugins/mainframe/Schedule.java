package io.jenkins.plugins.mainframe;

import hudson.model.Job;
import hudson.scheduler.CronTab;
import hudson.scheduler.Hash;
import hudson.scheduler.RareOrImpossibleDateException;
import hudson.triggers.TimerTrigger;
import hudson.triggers.Trigger;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.logging.Level;
import java.util.logging.Logger;
import jenkins.model.Jenkins;
import jenkins.model.ParameterizedJobMixIn.ParameterizedJob;

/** The next builds by schedule. Going through all jobs is not cheap, so it happens only now and then. */
final class Schedule {
    private static final Logger LOGGER = Logger.getLogger(Schedule.class.getName());
    private static final long KEEP = TimeUnit.SECONDS.toMillis(30);

    private List<Entry> entries = List.of();
    private long read;

    record Entry(String job, long at) {}

    /** Soonest first. */
    List<Entry> next(long now) {
        if (now - read > KEEP || entries.stream().anyMatch(e -> e.at < now)) {
            entries = read();
            read = now;
        }
        return entries;
    }

    private static List<Entry> read() {
        List<Entry> found = new ArrayList<>();
        for (Job<?, ?> job : Jenkins.get().allItems(Job.class)) {
            if (!(job instanceof ParameterizedJob<?, ?> triggered) || !job.isBuildable()) {
                continue;
            }
            for (Trigger<?> trigger : triggered.getTriggers().values()) {
                if (trigger instanceof TimerTrigger) {
                    Calendar next = next(job.getFullName(), trigger.getSpec());
                    if (next != null) {
                        found.add(new Entry(job.getFullName(), next.getTimeInMillis()));
                    }
                }
            }
        }
        found.sort(Comparator.comparingLong(Entry::at));
        return found;
    }

    /** The soonest time of all lines. A line {@code TZ=…} sets the time zone for those after it. */
    private static Calendar next(String job, String spec) {
        Hash hash = Hash.from(job);
        String zone = null;
        Calendar soonest = null;
        for (String text : spec.split("\\R")) {
            String line = text.strip();
            if (line.startsWith("TZ=")) {
                zone = line.substring(3).strip();
            } else if (!line.isEmpty() && !line.startsWith("#")) {
                Calendar next = next(line, hash, zone);
                if (next != null && (soonest == null || next.before(soonest))) {
                    soonest = next;
                }
            }
        }
        return soonest;
    }

    private static Calendar next(String line, Hash hash, String zone) {
        try {
            return new CronTab(line, 1, hash, zone).ceil(System.currentTimeMillis());
        } catch (IllegalArgumentException | RareOrImpossibleDateException e) {
            LOGGER.log(Level.FINE, e, () -> "No next time for " + line);
            return null;
        }
    }
}
