package io.jenkins.plugins.mainframe;

import com.fasterxml.jackson.databind.ObjectMapper;
import hudson.Extension;
import hudson.model.RootAction;
import java.io.IOException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import jenkins.model.Jenkins;
import org.kohsuke.accmod.Restricted;
import org.kohsuke.accmod.restrictions.NoExternalUse;
import org.kohsuke.stapler.QueryParameter;
import org.kohsuke.stapler.StaplerResponse2;
import org.kohsuke.stapler.verb.GET;

/** The page {@code /mainframe} and its data. */
@Extension
@Restricted(NoExternalUse.class)
public class MainframeAction implements RootAction {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final long OPEN = TimeUnit.SECONDS.toMillis(10);
    private static final int MOST_PAGES = 1000;

    /** When each open page last asked. The page makes up its ID, it says nothing about the person. */
    private final Map<String, Long> pages = new ConcurrentHashMap<>();

    @Override
    public String getIconFileName() {
        return "symbol-mainframe-screen plugin-mainframe";
    }

    @Override
    public String getDisplayName() {
        return "Mainframe";
    }

    @Override
    public String getUrlName() {
        return "mainframe";
    }

    @GET
    public void doSnapshot(@QueryParameter String page, StaplerResponse2 response) throws IOException {
        Jenkins.get().checkPermission(Jenkins.READ);
        LiveState.State state = LiveState.get().read();
        Snapshot snapshot = new ViewerSnapshot().of(state, EventLog.get().entries(), viewers(page));
        response.setContentType("application/json;charset=UTF-8");
        response.setHeader("Cache-Control", "no-store");
        JSON.writeValue(response.getOutputStream(), snapshot);
    }

    private int viewers(String page) {
        long now = System.currentTimeMillis();
        pages.values().removeIf(last -> now - last > OPEN);
        if (page != null && page.length() <= 20 && pages.size() < MOST_PAGES) {
            pages.put(page, now);
        }
        return pages.size();
    }
}
