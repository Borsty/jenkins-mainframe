package io.jenkins.plugins.mainframe;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import hudson.model.Item;
import hudson.model.Result;
import hudson.triggers.TimerTrigger;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Predicate;
import java.util.stream.StreamSupport;
import jenkins.model.Jenkins;
import org.htmlunit.html.HtmlPage;
import org.jenkinsci.plugins.workflow.cps.CpsFlowDefinition;
import org.jenkinsci.plugins.workflow.job.WorkflowJob;
import org.jenkinsci.plugins.workflow.job.WorkflowRun;
import org.jenkinsci.plugins.workflow.job.properties.PipelineTriggersJobProperty;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.jvnet.hudson.test.JenkinsRule;
import org.jvnet.hudson.test.MockAuthorizationStrategy;
import org.jvnet.hudson.test.junit.jupiter.WithJenkins;

@WithJenkins
class MainframeTest {
    private JenkinsRule jenkins;

    @BeforeEach
    void start(JenkinsRule rule) {
        jenkins = rule;
    }

    @Test
    void showsStageAndWhatItUses() throws Exception {
        jenkins.createSlave("agent-1", "linux", null);
        WorkflowRun run = run("shop", """
                node('linux') { stage('Tests') { lock('test-db') { sleep 600 } } }""");

        JsonNode shown = until(s -> has(
                running(s),
                b -> b.path("stage").asText().equals("Tests") && !b.path("uses").isEmpty()));
        JsonNode build = running(shown).get(0);
        assertEquals("shop", build.path("job").asText());
        assertEquals(1, build.path("number").asInt());
        assertEquals("lock:test-db", build.path("uses").get(0).asText());
        assertEquals("test-db", shown.path("targets").get(0).path("name").asText());
        assertEquals(0, shown.path("waiting").size());
        assertTrue(
                texts(shown).contains("shop #1 → Tests on agent-1"),
                texts(shown).toString());
        stop(run);
        assertTrue(texts(read()).contains("shop #1 was aborted"));
    }

    @Test
    void saysWhoHasTheLock() throws Exception {
        WorkflowRun holder = run("holder", "node { lock('db') { sleep 600 } }");
        until(s -> has(running(s), b -> !b.path("uses").isEmpty()));
        WorkflowRun other = run("other", "lock('db') { echo 'never' }");

        JsonNode wait = until(s ->
                        has(list(s, "waiting"), w -> w.path("kind").asText().equals("lock")))
                .path("waiting")
                .get(0);
        assertEquals("lock db, held by holder #1", wait.path("reason").asText());
        assertEquals(running(read()).get(0).path("id"), wait.path("blockedBy").get(0));
        stop(other);
        stop(holder);
    }

    @Test
    void saysWhichQuestionIsOpen() throws Exception {
        WorkflowRun run = run("web", "input 'Deploy to prod?'");
        JsonNode shown =
                until(s -> has(list(s, "waiting"), w -> w.path("kind").asText().equals("input")));
        assertEquals(
                "approval: Deploy to prod?",
                shown.path("waiting").get(0).path("reason").asText());
        assertTrue(
                texts(read()).contains("web #1 needs an approval: Deploy to prod?"),
                texts(shown).toString());
        stop(run);
    }

    @Test
    void saysWhichAgentIsMissing() throws Exception {
        jenkins.jenkins.setNumExecutors(1);
        WorkflowRun first = run("first", "node { sleep 600 }");
        until(s -> !running(s).isEmpty());
        WorkflowRun second = run("second", "node { sleep 600 }");
        WorkflowRun third = run("third", "node('arm') { sleep 600 }");

        JsonNode shown = until(s -> s.path("waiting").size() == 2
                && list(s, "waiting").stream()
                        .allMatch(w -> w.path("reason").asText().startsWith("agent")));
        List<String> reasons = list(shown, "waiting").stream()
                .map(w -> w.path("job").asText() + " " + w.path("reason").asText())
                .sorted()
                .toList();
        assertEquals(List.of("second agent: 1 of 1 busy", "third agent \"arm\": none online"), reasons);
        stop(third);
        stop(second);
        stop(first);
    }

    @Test
    void parallelBranchesHaveTheirOwnPlaces() throws Exception {
        WorkflowRun run = run("both", "parallel a: { node { sleep 600 } }, b: { node { sleep 600 } }");
        List<JsonNode> running = running(until(s -> running(s).size() == 2
                && running(s).stream().noneMatch(b -> b.path("stage").asText().isEmpty())));
        assertNotEquals(running.get(0).path("id"), running.get(1).path("id"));
        assertEquals(
                List.of("a", "b"),
                running.stream()
                        .map(b -> b.path("stage").asText())
                        .map(s -> s.replace("Branch: ", ""))
                        .sorted()
                        .toList());
        stop(run);
    }

    @Test
    void aBuildWithoutNodeDoesNotGetLost() throws Exception {
        WorkflowRun run = run("light", "sleep 600");
        JsonNode shown = until(s -> !s.path("waiting").isEmpty());
        assertEquals("step sleep", shown.path("waiting").get(0).path("reason").asText());
        stop(run);
    }

    @Test
    void hidesJobsTheViewerMayNotRead() throws Exception {
        WorkflowRun secret = run("secret-project", "node { lock('shared') { sleep 600 } }");
        until(s -> has(running(s), b -> !b.path("uses").isEmpty()));
        WorkflowRun open = run("open", "lock('shared') { echo 'never' }");
        until(s -> has(list(s, "waiting"), w -> w.path("kind").asText().equals("lock")));
        secret.getParent().addTrigger(new TimerTrigger("H 3 * * *"));
        jenkins.jenkins.setSecurityRealm(jenkins.createDummySecurityRealm());
        jenkins.jenkins.setAuthorizationStrategy(new MockAuthorizationStrategy()
                .grant(Jenkins.READ)
                .everywhere()
                .to("alice")
                .grant(Item.READ)
                .onItems(open.getParent())
                .to("alice"));

        try (JenkinsRule.WebClient alice = jenkins.createWebClient().login("alice")) {
            String text = alice.goTo("mainframe/snapshot", "application/json")
                    .getWebResponse()
                    .getContentAsString();
            assertFalse(text.contains("secret-project"), text);
            JsonNode shown = new ObjectMapper().readTree(text);
            assertEquals("another build", running(shown).get(0).path("job").asText());
            assertEquals(
                    "lock shared, held by another build",
                    shown.path("waiting").get(0).path("reason").asText());
            assertEquals(0, shown.path("targets").size());
        }
        try (JenkinsRule.WebClient nobody = jenkins.createWebClient().withThrowExceptionOnFailingStatusCode(false)) {
            assertFalse(nobody.goTo("mainframe/snapshot", null)
                    .getWebResponse()
                    .getContentAsString()
                    .contains("executors"));
        }
        stop(open);
        stop(secret);
    }

    @Test
    void showsTheScheduleAndResults() throws Exception {
        WorkflowJob job = jenkins.createProject(WorkflowJob.class, "nightly");
        job.addProperty(new PipelineTriggersJobProperty(List.of(new TimerTrigger("H 3 * * *"))));
        job.setDefinition(new CpsFlowDefinition("error 'broken'", true));
        jenkins.buildAndAssertStatus(Result.FAILURE, job);
        job.setDefinition(new CpsFlowDefinition("echo 'fine'", true));
        jenkins.buildAndAssertSuccess(job);

        JsonNode shown = read();
        assertEquals("nightly", shown.path("planned").get(0).path("job").asText());
        assertTrue(shown.path("planned").get(0).path("at").asLong() > System.currentTimeMillis());
        assertTrue(
                texts(shown).containsAll(List.of("nightly #1 FAILED", "nightly #2 is back to green")),
                texts(shown).toString());
    }

    @Test
    void thePageIsThere() throws Exception {
        try (JenkinsRule.WebClient client = jenkins.createWebClient()) {
            client.getOptions().setJavaScriptEnabled(false);
            HtmlPage page = client.goTo("mainframe/");
            assertEquals("Jenkins Mainframe", page.getTitleText());
            assertEquals("/jenkins/mainframe/snapshot", page.getBody().getAttribute("data-snapshot"));
            String script = page.getElementsByTagName("script")
                    .get(0)
                    .getAttributes()
                    .getNamedItem("src")
                    .getNodeValue();
            assertEquals(
                    200,
                    client.getPage(page.getFullyQualifiedUrl(script))
                            .getWebResponse()
                            .getStatusCode());
            assertTrue(client.goTo("").getWebResponse().getContentAsString().contains("/mainframe\""));
        }
    }

    private WorkflowRun run(String name, String script) throws Exception {
        WorkflowJob job = jenkins.createProject(WorkflowJob.class, name);
        job.setDefinition(new CpsFlowDefinition(script, true));
        return job.scheduleBuild2(0).waitForStart();
    }

    private void stop(WorkflowRun run) throws Exception {
        run.doStop();
        jenkins.assertBuildStatus(Result.ABORTED, jenkins.waitForCompletion(run));
    }

    private JsonNode read() throws Exception {
        try (JenkinsRule.WebClient client = jenkins.createWebClient()) {
            return new ObjectMapper()
                    .readTree(client.goTo("mainframe/snapshot?page=test", "application/json")
                            .getWebResponse()
                            .getContentAsString());
        }
    }

    private JsonNode until(Predicate<JsonNode> condition) throws Exception {
        JsonNode snapshot = null;
        for (int i = 0; i < 60; i++) {
            snapshot = read();
            if (condition.test(snapshot)) {
                return snapshot;
            }
            Thread.sleep(500);
        }
        throw new AssertionError("Not within 30 s: " + snapshot);
    }

    private static List<JsonNode> running(JsonNode snapshot) {
        List<JsonNode> builds = new ArrayList<>();
        snapshot.path("nodes")
                .forEach(n -> n.path("executors").forEach(e -> {
                    if (!e.isNull()) {
                        builds.add(e);
                    }
                }));
        return builds;
    }

    private static List<JsonNode> list(JsonNode snapshot, String name) {
        return StreamSupport.stream(snapshot.path(name).spliterator(), false).toList();
    }

    private static boolean has(List<JsonNode> nodes, Predicate<JsonNode> condition) {
        return nodes.stream().anyMatch(condition);
    }

    private static List<String> texts(JsonNode snapshot) {
        return list(snapshot, "events").stream()
                .map(e -> e.path("text").asText())
                .toList();
    }
}
