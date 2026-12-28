package io.jenkins.plugins.mainframe;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class StepTargetsTest {
    @ParameterizedTest
    @CsvSource({
        "https://git.example.com/shop/cart.git, git.example.com",
        "https://ci:geheim@git.example.com:8443/shop.git, git.example.com",
        "git@git.example.com:shop/cart.git, git.example.com",
        "ssh://git@git.example.com/shop.git, git.example.com",
        "/srv/git/shop.git, shop.git",
        "file:///srv/git/shop.git/, shop.git",
        "https://ci:ge heim@git.example.com/shop.git, repository",
    })
    void onlyTheHostOfAnAddress(String url, String expected) {
        assertEquals(expected, StepTargets.host(url));
    }

    @Test
    void knowsWhatStepsUse() {
        assertEquals(
                List.of("git:example.com", "credentials:deploy-key"),
                ids("git", Map.of("url", "https://example.com/x", "credentialsId", "deploy-key")));
        assertEquals(List.of("lock:test-db"), ids("lock", Map.of("resource", "test-db")));
        assertEquals(List.of("nomad:prod"), ids("nomadDeploy", Map.of("cluster", "prod")));
        assertEquals(
                List.of("registry:registry.example.com"),
                ids("dockerBuild", Map.of("image", "registry.example.com/shop:1")));
        assertEquals(List.of("registry:registry"), ids("dockerBuild", Map.of("image", "team/shop:1")));
        assertEquals(
                List.of("credentials:nexus"),
                ids("withCredentials", Map.of("bindings", List.of(Map.of("credentialsId", "nexus")))));
        assertEquals(List.of(), ids("sh", Map.of("script", "curl https://example.com")));
    }

    private static List<String> ids(String step, Map<String, ?> arguments) {
        return StepTargets.of(step, arguments).stream().map(Snapshot.Target::id).toList();
    }
}
