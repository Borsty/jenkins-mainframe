package io.jenkins.plugins.mainframe;

import hudson.Extension;
import hudson.ExtensionList;
import hudson.model.Computer;
import hudson.model.Executor;
import hudson.model.Job;
import hudson.model.Label;
import hudson.model.Node;
import hudson.model.Queue;
import hudson.model.Run;
import hudson.model.queue.CauseOfBlockage;
import hudson.scm.SCM;
import hudson.security.ACL;
import hudson.security.ACLContext;
import io.jenkins.plugins.mainframe.Snapshot.Target;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.logging.Level;
import java.util.logging.Logger;
import jenkins.model.Jenkins;
import jenkins.triggers.SCMTriggerItem;
import org.jenkinsci.plugins.workflow.flow.FlowExecution;
import org.jenkinsci.plugins.workflow.flow.FlowExecutionOwner;

/**
 * What Jenkins does at the moment, for all jobs. All viewers share it, and it is only read while somebody looks at it.
 * {@link ViewerSnapshot} reduces it to what a viewer may see.
 */
@Extension
public class LiveState {
    private static final Logger LOGGER = Logger.getLogger(LiveState.class.getName());
    private static final long KEEP = 1500;
    private static final long FORGET_TARGET = TimeUnit.MINUTES.toMillis(30);
    /** Shorter waits are only the time between two steps. */
    private static final long SHORT_WAIT = TimeUnit.SECONDS.toMillis(3);

    private final Schedule schedule = new Schedule();
    private final Map<Target, TargetUse> targets = new LinkedHashMap<>();
    private final Map<String, Long> estimates = new HashMap<>();
    private Map<String, String> stages = Map.of();
    private Set<String> questions = Set.of();
    private State state;

    record State(
            long at,
            List<Schedule.Entry> planned,
            List<Wait> waiting,
            List<NodeState> nodes,
            Map<Target, Set<String>> targets) {}

    /** @param build {@code null} if this is not a build, for example the scan of a repository */
    record Work(String id, BuildRef build, String stage, long started, long estimated, Set<Target> targets) {}

    /**
     * @param holder the build that has the lock, {@code null} if unknown
     * @param blockers the IDs of the builds it waits for
     */
    record Wait(
            String id,
            BuildRef build,
            long since,
            String kind,
            String reason,
            BuildRef holder,
            List<String> blockers) {}

    record NodeState(String name, String label, boolean online, boolean starting, List<Work> executors) {}

    private record TargetUse(long last, Set<String> jobs) {}

    static LiveState get() {
        return ExtensionList.lookupSingleton(LiveState.class);
    }

    synchronized State read() {
        long now = System.currentTimeMillis();
        if (state == null || now - state.at >= KEEP) {
            try (ACLContext ignored = ACL.as2(ACL.SYSTEM2)) {
                state = new Reader(now).read();
            }
        }
        return state;
    }

    /** One pass over Jenkins. */
    private class Reader {
        private final long now;
        private final Map<Run<?, ?>, List<Branch>> pipelines = new LinkedHashMap<>();
        private final Map<String, BuildRef> lockHolders = new HashMap<>();
        private final Map<String, Integer> places = new HashMap<>();
        private final Map<String, String> newStages = new HashMap<>();
        private final Set<Run<?, ?>> shown = new HashSet<>();

        Reader(long now) {
            this.now = now;
        }

        State read() {
            List<Computer> computers = new ArrayList<>(List.of(Jenkins.get().getComputers()));
            computers.removeIf(c -> c.getNumExecutors() == 0 && c.countBusy() == 0);
            for (Computer computer : Jenkins.get().getComputers()) {
                computer.getExecutors().forEach(this::addPipeline);
                computer.getOneOffExecutors().forEach(this::addPipeline); // pipelines outside of a node
            }
            pipelines.forEach((run, branches) ->
                    branches.forEach(b -> b.locks().forEach(lock -> lockHolders.putIfAbsent(lock, BuildRef.of(run)))));

            List<NodeState> nodes = computers.stream().map(this::node).toList();
            List<Wait> waiting = new ArrayList<>(queue());
            pipelines.forEach((run, branches) -> waiting.addAll(waits(run, branches)));
            waiting.sort(Comparator.comparingLong(Wait::since));

            report(nodes, waiting);
            stages = newStages;
            estimates.keySet().retainAll(pipelinesAndBuilds(nodes));
            return new State(now, schedule.next(now), waiting, nodes, targetsOf(nodes));
        }

        private void addPipeline(Executor executor) {
            Run<?, ?> run = run(executor.getCurrentExecutable());
            if (run != null && !pipelines.containsKey(run) && run instanceof FlowExecutionOwner.Executable pipeline) {
                FlowExecutionOwner owner = pipeline.asFlowExecutionOwner();
                FlowExecution execution = owner == null ? null : owner.getOrNull();
                pipelines.put(run, execution == null ? List.of() : branches(run, execution));
            }
        }

        /** One pipeline that cannot be read must not take the page away from everybody. */
        private List<Branch> branches(Run<?, ?> run, FlowExecution execution) {
            try {
                return Branch.of(execution);
            } catch (RuntimeException e) {
                LOGGER.log(Level.FINE, e, () -> "Cannot read the steps of " + run);
                return List.of();
            }
        }

        private NodeState node(Computer computer) {
            Node node = computer.getNode();
            Map<Run<?, ?>, Integer> branchesUsed = new HashMap<>();
            List<Work> work = new ArrayList<>();
            for (Executor executor : computer.getExecutors()) {
                work.add(work(executor, computer, branchesUsed));
            }
            String label = node == null ? "" : node.getLabelString();
            boolean online = computer.isOnline();
            return new NodeState(computer.getDisplayName(), label, online, !online && computer.isConnecting(), work);
        }

        private Work work(Executor executor, Computer computer, Map<Run<?, ?>, Integer> branchesUsed) {
            Queue.Executable executable = executor.getCurrentExecutable();
            if (executable == null) {
                return null;
            }
            Run<?, ?> run = run(executable);
            if (run == null) {
                String id = "x" + computer.getName() + "/" + executor.getNumber();
                return new Work(id, null, "", now - executor.getElapsedTime(), 0, Set.of());
            }
            shown.add(run);
            BuildRef build = BuildRef.of(run);
            String stage = "";
            Set<Target> uses = new LinkedHashSet<>();
            List<Branch> here = pipelines.getOrDefault(run, List.of()).stream()
                    .filter(b -> computer.getName().equals(b.node()))
                    .toList();
            if (!here.isEmpty()) {
                // Several executors of one node: one branch for each
                int index = branchesUsed.merge(run, 1, Integer::sum) - 1;
                Branch branch = here.get(Math.min(index, here.size() - 1));
                stage = branch.stage();
                uses.addAll(branch.targets());
                if (branch.step().equals("checkout") && uses.isEmpty()) {
                    uses.addAll(repositories(run.getParent()));
                }
            }
            String id = place(build);
            if (!stage.isEmpty()) {
                newStages.put(id, stage);
                if (!stage.equals(stages.get(id))) {
                    EventLog.get().add("info", build, "→ " + stage + " on " + computer.getDisplayName());
                }
            }
            long estimated = estimates.computeIfAbsent(build.id(), key -> Math.max(0, run.getEstimatedDuration()));
            return new Work(id, build, stage, run.getStartTimeInMillis(), estimated, uses);
        }

        /** The ID of the build, or one of its own for each further place where the build shows up. */
        private String place(BuildRef build) {
            int count = places.merge(build.id(), 1, Integer::sum);
            return count == 1 ? build.id() : build.id() + "~" + count;
        }

        private List<Wait> queue() {
            List<Wait> waits = new ArrayList<>();
            for (Queue.Item item : Queue.getInstance().getItems()) {
                if (!(item.task.getOwnerTask() instanceof Job<?, ?> job)) {
                    continue;
                }
                Run<?, ?> run = run(item.task.getOwnerExecutable());
                BuildRef build = run == null ? BuildRef.queued(item.getId(), job) : BuildRef.of(run);
                if (run != null) {
                    shown.add(run);
                }
                String reason = item instanceof Queue.BuildableItem ? agents(item.getAssignedLabel()) : null;
                if (reason == null) {
                    CauseOfBlockage cause = item.getCauseOfBlockage();
                    reason = cause == null ? "in the queue" : cause.getShortDescription();
                }
                waits.add(new Wait(place(build), build, item.getInQueueSince(), "agent", reason, null, List.of()));
            }
            return waits;
        }

        /** Why no agent takes it, {@code null} if one could. */
        private String agents(Label label) {
            int all = 0;
            int busy = 0;
            for (Computer computer : Jenkins.get().getComputers()) {
                Node node = computer.getNode();
                boolean fits =
                        node != null && (label == null ? node.getMode() == Node.Mode.NORMAL : label.contains(node));
                if (fits && computer.isOnline() && computer.isAcceptingTasks()) {
                    all += computer.countExecutors();
                    busy += computer.countBusy();
                }
            }
            String name = label == null ? "agent" : "agent \"" + label.getDisplayName() + "\"";
            if (all == 0) {
                return name + ": none online";
            }
            return busy < all ? null : name + ": " + busy + " of " + all + " busy";
        }

        private List<Wait> waits(Run<?, ?> run, List<Branch> branches) {
            BuildRef build = BuildRef.of(run);
            List<Wait> waits = new ArrayList<>();
            for (Branch branch : branches) {
                if (branch.step().equals("input")) {
                    String question = StepTargets.text(branch.arguments(), "message", "continue?");
                    waits.add(wait(build, branch, "input", "approval: " + question, null));
                } else if (branch.step().equals("lock") && branch.pending()) {
                    String lock = StepTargets.lockName(branch.arguments());
                    waits.add(wait(build, branch, "lock", "lock " + lock, lockHolders.get(lock)));
                }
            }
            // It would not show up anywhere: outside of a node, and none of the above
            if (waits.isEmpty() && !shown.contains(run)) {
                branches.stream()
                        .filter(b -> !b.step().isEmpty() && now - b.since() > SHORT_WAIT)
                        .findFirst()
                        .ifPresent(b -> waits.add(wait(build, b, "other", without(b), null)));
            }
            return waits;
        }

        private String without(Branch branch) {
            return branch.step().equals("build")
                    ? "job " + StepTargets.text(branch.arguments(), "job", "")
                    : "step " + branch.step();
        }

        private Wait wait(BuildRef build, Branch branch, String kind, String reason, BuildRef holder) {
            List<String> blockers = holder == null ? List.of() : List.of(holder.id());
            return new Wait(place(build), build, branch.since(), kind, reason, holder, blockers);
        }

        private void report(List<NodeState> nodes, List<Wait> waiting) {
            Set<String> asked = new HashSet<>();
            for (Wait wait : waiting) {
                if (wait.kind().equals("input")) {
                    String key = wait.build().id() + wait.since();
                    asked.add(key);
                    if (!questions.contains(key)) {
                        EventLog.get().add("waiting", wait.build(), "needs an " + wait.reason());
                    }
                }
            }
            questions = asked;
        }

        private Set<String> pipelinesAndBuilds(List<NodeState> nodes) {
            Set<String> ids = new HashSet<>();
            for (NodeState node : nodes) {
                for (Work work : node.executors()) {
                    if (work != null && work.build() != null) {
                        ids.add(work.build().id());
                    }
                }
            }
            return ids;
        }

        /** Also those used a short time ago, so that the column does not jump. */
        private Map<Target, Set<String>> targetsOf(List<NodeState> nodes) {
            for (NodeState node : nodes) {
                for (Work work : node.executors()) {
                    if (work == null) {
                        continue;
                    }
                    for (Target target : work.targets()) {
                        Set<String> jobs = new HashSet<>();
                        if (targets.containsKey(target)) {
                            jobs.addAll(targets.get(target).jobs());
                        }
                        jobs.add(work.build().job());
                        targets.put(target, new TargetUse(now, jobs));
                    }
                }
            }
            targets.values().removeIf(use -> now - use.last() > FORGET_TARGET);
            Map<Target, Set<String>> copy = new LinkedHashMap<>();
            targets.forEach((target, use) -> copy.put(target, use.jobs()));
            return copy;
        }
    }

    /** The build that an executor works for, also if it is only a part of a pipeline. */
    private static Run<?, ?> run(Queue.Executable executable) {
        Queue.Executable current = executable;
        while (current != null && !(current instanceof Run)) {
            current = current.getParentExecutable();
        }
        return (Run<?, ?>) current;
    }

    /** For {@code checkout scm}: the step does not say where it gets the sources from, the job does. */
    private static Set<Target> repositories(Job<?, ?> job) {
        Set<Target> found = new LinkedHashSet<>();
        SCMTriggerItem item = SCMTriggerItem.SCMTriggerItems.asSCMTriggerItem(job);
        if (item != null) {
            for (SCM scm : item.getSCMs()) {
                String[] key = scm.getKey().split(" ", 2); // such as "git https://example.com/shop.git"
                if (key.length == 2) {
                    found.add(StepTargets.target("git", StepTargets.host(key[1])));
                }
            }
        }
        return found;
    }
}
