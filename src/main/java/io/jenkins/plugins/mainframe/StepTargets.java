package io.jenkins.plugins.mainframe;

import io.jenkins.plugins.mainframe.Snapshot.Target;
import java.net.URI;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import org.jenkinsci.plugins.structs.describable.UninstantiatedDescribable;

/**
 * What a step uses, as far as its parameters tell. Steps are known by name only, their plugins do not have to be
 * installed. What a shell script calls stays unknown.
 */
final class StepTargets {
    private StepTargets() {}

    static Set<Target> of(String step, Map<String, ?> arguments) {
        Set<Target> targets = new LinkedHashSet<>();
        switch (step) {
            case "git", "checkout" -> find("url", arguments).forEach(url -> targets.add(target("git", host(url))));
            case "lock" -> targets.add(target("lock", lockName(arguments)));
            case "nomadDeploy", "nomadPlan", "nomadPromote", "nomadRollback" ->
                targets.add(target("nomad", text(arguments, "cluster", "nomad")));
            case "dockerBuild", "registryLogin" ->
                targets.add(target("registry", text(arguments, "registry", registry(text(arguments, "image", "")))));
            case "withDockerRegistry" ->
                find("url", arguments).forEach(url -> targets.add(target("registry", host(url))));
            case "apidogRun" -> targets.add(target("tests", "apidog"));
            case "build" -> targets.add(target("job", text(arguments, "job", "another job")));
            default -> {
                // only its credentials, if any
            }
        }
        find("credentialsId", arguments).forEach(id -> targets.add(target("credentials", id)));
        return targets;
    }

    static String lockName(Map<String, ?> arguments) {
        return text(arguments, "resource", text(arguments, "label", "resource"));
    }

    static Target target(String kind, String name) {
        return new Target(kind + ":" + name, kind, name);
    }

    static String text(Map<String, ?> arguments, String key, String otherwise) {
        return arguments.get(key) instanceof String s && !s.isBlank() ? s : otherwise;
    }

    /** Only the host, never a path or a password. For a directory, its name. */
    static String host(String url) {
        String rest = url.strip();
        if (!rest.contains("://") && rest.matches("[^/]+:.*")) {
            rest = "ssh://" + rest.replaceFirst(":", "/"); // git@example.com:shop.git
        }
        try {
            URI uri = URI.create(rest);
            if (uri.getHost() != null) {
                return uri.getHost();
            }
        } catch (IllegalArgumentException e) {
            return "repository";
        }
        String path = rest.replaceFirst("^file:/*", "/").replaceFirst("/+$", "");
        return rest.contains("@") ? "repository" : path.substring(path.lastIndexOf('/') + 1);
    }

    private static String registry(String image) {
        String first = image.split("/", 2)[0];
        return image.contains("/") && (first.contains(".") || first.contains(":")) ? first : "registry";
    }

    /** All texts with this key, however deep they are in the parameters. */
    private static Set<String> find(String key, Object value) {
        Set<String> found = new LinkedHashSet<>();
        if (value instanceof UninstantiatedDescribable describable) {
            found.addAll(find(key, describable.getArguments()));
        } else if (value instanceof Map<?, ?> map) {
            map.forEach((k, v) -> {
                if (key.equals(k) && v instanceof String s && !s.isBlank()) {
                    found.add(s);
                } else {
                    found.addAll(find(key, v));
                }
            });
        } else if (value instanceof Collection<?> list) {
            list.forEach(v -> found.addAll(find(key, v)));
        }
        return found;
    }
}
