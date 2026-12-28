package io.jenkins.plugins.mainframe;

import io.jenkins.plugins.mainframe.Snapshot.Target;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.jenkinsci.plugins.workflow.actions.ArgumentsAction;
import org.jenkinsci.plugins.workflow.actions.BodyInvocationAction;
import org.jenkinsci.plugins.workflow.actions.LabelAction;
import org.jenkinsci.plugins.workflow.actions.TimingAction;
import org.jenkinsci.plugins.workflow.actions.WorkspaceAction;
import org.jenkinsci.plugins.workflow.flow.FlowExecution;
import org.jenkinsci.plugins.workflow.graph.BlockEndNode;
import org.jenkinsci.plugins.workflow.graph.BlockStartNode;
import org.jenkinsci.plugins.workflow.graph.FlowNode;
import org.jenkinsci.plugins.workflow.graph.StepNode;
import org.jenkinsci.plugins.workflow.steps.StepDescriptor;

/**
 * What one branch of a pipeline does at the moment. A pipeline without {@code parallel} has exactly one.
 *
 * @param step the name of the current step, may be empty
 * @param pending whether the step has a block that has not begun yet, such as {@code lock} without the lock
 * @param stage the innermost stage or parallel branch, may be empty
 * @param node the node it runs on, {@code null} outside of {@code node}
 * @param locks the locks it has
 */
record Branch(
        String step,
        Map<String, ?> arguments,
        boolean pending,
        long since,
        String stage,
        String node,
        Set<String> locks,
        Set<Target> targets) {

    static List<Branch> of(FlowExecution execution) {
        List<Branch> branches = new ArrayList<>();
        for (FlowNode head : execution.getCurrentHeads()) {
            // A parallel branch that is done stays here until the others are done, too.
            // A pipeline that is just starting has none yet.
            if (head != null && !(head instanceof BlockEndNode)) {
                branches.add(of(head));
            }
        }
        return branches;
    }

    private static Branch of(FlowNode head) {
        String stage = "";
        String node = null;
        Set<String> locks = new LinkedHashSet<>();
        Set<Target> targets = new LinkedHashSet<>(StepTargets.of(name(head), arguments(head)));
        List<FlowNode> blocks = new ArrayList<>(head.getEnclosingBlocks());
        if (head instanceof BlockStartNode) {
            blocks.add(0, head);
        }
        for (FlowNode block : blocks) {
            LabelAction label = block.getAction(LabelAction.class);
            if (stage.isEmpty() && label != null) {
                stage = label.getDisplayName();
            }
            WorkspaceAction workspace = block.getAction(WorkspaceAction.class);
            if (node == null && workspace != null) {
                node = workspace.getNode();
            }
            if (block != head) {
                String step = name(block);
                Map<String, ?> arguments = arguments(block);
                targets.addAll(StepTargets.of(step, arguments));
                if (step.equals("lock")) {
                    locks.add(StepTargets.lockName(arguments));
                }
            }
        }
        boolean pending = head instanceof BlockStartNode && !isBody(head);
        long since = TimingAction.getStartTime(head);
        return new Branch(name(head), arguments(head), pending, since, stage, node, locks, targets);
    }

    /** Empty for the start of a block, its step has a node of its own. */
    private static String name(FlowNode node) {
        if (isBody(node) || !(node instanceof StepNode step)) {
            return "";
        }
        StepDescriptor descriptor = step.getDescriptor(); // null if its plugin is gone
        return descriptor == null ? "" : descriptor.getFunctionName();
    }

    private static Map<String, ?> arguments(FlowNode node) {
        return ArgumentsAction.getResolvedArguments(node);
    }

    private static boolean isBody(FlowNode node) {
        return node.getAction(BodyInvocationAction.class) != null;
    }
}
