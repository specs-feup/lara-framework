package org.lara.interpreter.weaver;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.io.File;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.lara.interpreter.joptions.config.interpreter.LaraiKeys;
import org.lara.interpreter.joptions.keys.FileList;
import org.lara.interpreter.weaver.interf.AGear;
import org.lara.interpreter.weaver.interf.JoinPoint2;
import org.lara.interpreter.weaver.options.WeaverOption;
import org.suikasoft.jOptions.Interfaces.DataStore;

import pt.up.fe.specs.util.SpecsIo;

/**
 * Session lifecycle of {@link LaraWeaverEngine}: option isolation, cleanup on both exit paths, and temporary
 * source ownership.
 */
@DisplayName("LaraWeaverEngine Tests")
class LaraWeaverEngineTest {

    @TempDir
    Path tempDir;

    private TestLaraWeaverEngine weaverEngine;
    private DataStore options;
    private FileList callerSources;

    /** Records lifecycle calls and can fail on demand. */
    private static class TestLaraWeaverEngine extends LaraWeaverEngine {
        private final List<String> calls = new ArrayList<>();
        private boolean beginResult = true;
        private RuntimeException beginFailure;
        private RuntimeException closeFailure;
        private List<File> lastSources;

        @Override
        protected boolean begin(List<File> sources, File outputDir, DataStore dataStore) {
            calls.add("begin");
            lastSources = sources;
            dataStore.set(LaraiKeys.DEBUG_MODE, true);
            if (beginFailure != null) {
                throw beginFailure;
            }
            return beginResult;
        }

        @Override
        protected boolean close() {
            calls.add("close");
            if (closeFailure != null) {
                throw closeFailure;
            }
            return true;
        }

        @Override
        protected void dispose() {
            calls.add("dispose");
        }

        @Override
        public String getRoot() {
            return "testRoot";
        }

        @Override
        public JoinPoint2<?, ?> getRootJp() {
            return null;
        }

        @Override
        public List<AGear> getGears() {
            return List.of();
        }

        @Override
        public List<WeaverOption> getOptions() {
            return List.of();
        }

        @Override
        public boolean implementsEvents() {
            return true;
        }
    }

    @BeforeEach
    void setUp() {
        weaverEngine = new TestLaraWeaverEngine();
        var source = tempDir.resolve("source1.txt").toFile();
        SpecsIo.write(source, "");
        callerSources = FileList.newInstance(source);

        options = DataStore.newInstance(LaraiKeys.STORE_DEFINITION);
        options.set(LaraiKeys.OUTPUT_FOLDER, tempDir.resolve("output").toFile());
        options.set(LaraiKeys.WORKSPACE_FOLDER, callerSources);
        weaverEngine.setData(options);
    }

    @Test
    @DisplayName("run() exposes a private copy of the options and restores the caller's on end()")
    void runUsesPrivateOptions() {
        assertThat(weaverEngine.run(options)).isTrue();

        var runOptions = weaverEngine.getData().orElseThrow();
        assertThat(runOptions).isNotSameAs(options);
        assertThat(runOptions.get(LaraiKeys.DEBUG_MODE)).isTrue();
        assertThat(options.hasValue(LaraiKeys.DEBUG_MODE)).isFalse();
        assertThat(weaverEngine.getLaraWeaverStateTry()).isPresent();

        assertThat(weaverEngine.end()).isTrue();
        assertThat(weaverEngine.getData()).containsSame(options);
        assertThat(weaverEngine.getLaraWeaverStateTry()).isEmpty();
        assertThat(weaverEngine.calls).containsExactly("begin", "close", "dispose");
    }

    @Test
    @DisplayName("run() returns false when begin() reports failure, and keeps the session open")
    void runReturnsBeginResult() {
        weaverEngine.beginResult = false;

        assertThat(weaverEngine.run(options)).isFalse();
        assertThat(weaverEngine.getLaraWeaverStateTry()).isPresent();
    }

    @Test
    @DisplayName("a throwing begin() disposes the session and leaves no state behind")
    void failedBeginDisposes() {
        weaverEngine.beginFailure = new IllegalStateException("begin failed");

        var failure = assertThrows(IllegalStateException.class,
                () -> weaverEngine.run(new String[] { "a.cpp" }, new String[] { "int a;" }, options));

        assertThat(failure).hasMessage("begin failed");
        assertThat(weaverEngine.calls).containsExactly("begin", "dispose");
        assertThat(weaverEngine.lastSources.getFirst().getParentFile()).doesNotExist();
        assertThat(weaverEngine.getLaraWeaverStateTry()).isEmpty();
        assertThat(weaverEngine.getData()).containsSame(options);
        assertThat(weaverEngine.end()).isTrue();
    }

    @Test
    @DisplayName("a throwing close() still disposes the session")
    void failedCloseDisposes() {
        weaverEngine.run(options);
        weaverEngine.closeFailure = new IllegalStateException("close failed");

        assertThrows(IllegalStateException.class, weaverEngine::end);

        assertThat(weaverEngine.calls).containsExactly("begin", "close", "dispose");
        assertThat(weaverEngine.getLaraWeaverStateTry()).isEmpty();
        assertThat(weaverEngine.end()).isTrue();
    }

    @Test
    @DisplayName("end() is idempotent and safe without a session")
    void endIsIdempotent() {
        assertThat(weaverEngine.end()).isTrue();
        weaverEngine.run(options);
        assertThat(weaverEngine.end()).isTrue();
        assertThat(weaverEngine.end()).isTrue();
        assertThat(weaverEngine.calls).containsExactly("begin", "close", "dispose");
    }

    @Test
    @DisplayName("run(filenames, codes) writes sources to a session folder without touching caller options")
    void temporarySourcesBelongToTheSession() {
        weaverEngine.run(new String[] { "nested/source.cpp" }, new String[] { "int main() {}" }, options);

        File temporarySource = weaverEngine.lastSources.getFirst();
        assertThat(temporarySource).hasName("source.cpp").hasContent("int main() {}");
        assertThat(options.get(LaraiKeys.WORKSPACE_FOLDER)).isEqualTo(callerSources);

        weaverEngine.end();
        assertThat(temporarySource.getParentFile()).doesNotExist();
    }

    @Test
    @DisplayName("starting a new session ends the previous one first")
    void newRunReplacesActiveSession() {
        weaverEngine.run(new String[] { "first.cpp" }, new String[] { "int first;" }, options);
        File firstFolder = weaverEngine.lastSources.getFirst().getParentFile();
        var firstState = weaverEngine.getLaraWeaverState();

        weaverEngine.run(new String[] { "second.cpp" }, new String[] { "int second;" }, options);

        assertThat(firstFolder).doesNotExist();
        assertThat(weaverEngine.getLaraWeaverState()).isNotSameAs(firstState);
        assertThat(weaverEngine.calls).containsExactly("begin", "close", "dispose", "begin");
        weaverEngine.end();
    }

    @Test
    @DisplayName("run(filenames, codes) rejects mismatched arrays and unusable names")
    void rejectsInvalidSources() {
        var mismatch = assertThrows(RuntimeException.class,
                () -> weaverEngine.run(new String[] { "a", "b" }, new String[] { "x" }, options));
        assertThat(mismatch.getMessage()).contains("2 vs 1");

        assertThrows(RuntimeException.class,
                () -> weaverEngine.run(new String[] { ".." }, new String[] { "x" }, options));
        assertThat(weaverEngine.calls).isEmpty();
    }

    @Test
    @DisplayName("getClass() loads through the session class loader")
    void getClassUsesSessionState() {
        var noSession = assertThrows(RuntimeException.class, () -> weaverEngine.getClass("java.lang.String"));
        assertThat(noSession.getMessage()).contains("No LARA weaver state defined");

        weaverEngine.run(options);
        assertThat(weaverEngine.getClass("java.lang.String")).isEqualTo(String.class);
        var missing = assertThrows(RuntimeException.class, () -> weaverEngine.getClass("com.nonexistent.Class"));
        assertThat(missing.getCause()).isInstanceOf(ClassNotFoundException.class);
    }
}
