package io.jenkins.plugins.mainframe;

import hudson.model.Item;
import hudson.security.AccessDeniedException3;
import io.jenkins.plugins.mainframe.LiveState.NodeState;
import io.jenkins.plugins.mainframe.LiveState.State;
import io.jenkins.plugins.mainframe.LiveState.Wait;
import io.jenkins.plugins.mainframe.LiveState.Work;
import io.jenkins.plugins.mainframe.Snapshot.Target;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import jenkins.model.Jenkins;

/** Reduces the state to the jobs that the current user may read. */
final class ViewerSnapshot {
    private static final int MOST_PLANNED = 20;

    private final Map<String, Boolean> readable = new HashMap<>();

    Snapshot of(State state, List<EventLog.Entry> events, int viewers) {
        return new Snapshot(
                System.currentTimeMillis(),
                state.planned().stream()
                        .filter(p -> mayRead(p.job()))
                        .limit(MOST_PLANNED)
                        .map(p -> new Snapshot.Planned(BuildRef.name(p.job()), p.at()))
                        .toList(),
                state.waiting().stream()
                        .filter(w -> mayRead(w.build().job()))
                        .map(this::waiting)
                        .toList(),
                state.nodes().stream().map(this::node).toList(),
                state.targets().entrySet().stream()
                        .filter(t -> t.getValue().stream().anyMatch(this::mayRead))
                        .map(Map.Entry::getKey)
                        .toList(),
                events.stream()
                        .filter(e -> e.job() == null || mayRead(e.job()))
                        .map(EventLog.Entry::event)
                        .toList(),
                viewers);
    }

    private Snapshot.Waiting waiting(Wait wait) {
        String reason = wait.reason();
        if (wait.holder() != null) {
            boolean known = mayRead(wait.holder().job());
            reason += ", held by " + (known ? wait.holder().title() : "another build");
        }
        BuildRef build = wait.build();
        return new Snapshot.Waiting(
                wait.id(),
                BuildRef.name(build.job()),
                build.number(),
                wait.since(),
                wait.kind(),
                reason,
                wait.blockers());
    }

    private Snapshot.BuildNode node(NodeState node) {
        List<Snapshot.Running> executors = new ArrayList<>();
        for (Work work : node.executors()) {
            executors.add(work == null ? null : running(work));
        }
        return new Snapshot.BuildNode(node.name(), node.label(), node.online(), node.starting(), executors);
    }

    private Snapshot.Running running(Work work) {
        BuildRef build = work.build();
        if (build == null || !mayRead(build.job())) {
            // The executor is busy, that is all this viewer may know.
            String name = build == null ? "other work" : "another build";
            return new Snapshot.Running(work.id(), name, 0, "", work.started(), 0, List.of(), 0);
        }
        return new Snapshot.Running(
                work.id(),
                BuildRef.name(build.job()),
                build.number(),
                work.stage(),
                work.started(),
                work.estimated(),
                work.targets().stream().map(Target::id).toList(),
                0);
    }

    private boolean mayRead(String job) {
        return readable.computeIfAbsent(job, name -> {
            try {
                Item item = Jenkins.get().getItemByFullName(name);
                return item != null && item.hasPermission(Item.READ);
            } catch (AccessDeniedException3 e) {
                return false; // may know that it exists, but not read it
            }
        });
    }
}
