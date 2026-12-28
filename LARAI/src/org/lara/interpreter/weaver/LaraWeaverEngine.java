/**
 * Copyright 2023 SPeCS.
 * <p>
 * Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in compliance with
 * the License. You may obtain a copy of the License at
 * <p>
 * http://www.apache.org/licenses/LICENSE-2.0
 * <p>
 * Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on
 * an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the License for the
 * specific language governing permissions and limitations under the License.
 */

package org.lara.interpreter.weaver;

import java.io.File;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import org.lara.interpreter.joptions.config.interpreter.LaraiKeys;
import org.lara.interpreter.joptions.keys.FileList;
import org.lara.interpreter.weaver.events.EventTrigger;
import org.lara.interpreter.weaver.interf.WeaverEngine;
import org.suikasoft.jOptions.Interfaces.DataStore;

import pt.up.fe.specs.util.SpecsIo;

/**
 * Base class for LARA weavers.
 * <p>
 * An engine hosts at most one session at a time: {@link #run(DataStore)} opens it and {@link #end()} closes it.
 * Each session works on a private copy of the caller's options, so values derived during a session (temporary
 * sources, inferred settings) never leak into the caller's DataStore or into the next session. Every resource
 * acquired by a session is released through {@link #dispose()}, whether the session ends normally or
 * {@link #begin(List, File, DataStore)} fails.
 * <p>
 * An engine runs one call at a time, but consecutive calls may come from different threads: Lara-JS runs sessions
 * on a thread pool and queries them from the Node thread. Do not keep session state in thread-locals. Independent
 * sessions use independent engines and may run at the same time.
 */
public abstract class LaraWeaverEngine extends WeaverEngine {
    protected DataStore dataStore;
    private Session session;

    /** Resources owned by the active session. */
    private final class Session implements AutoCloseable {
        private final DataStore callerOptions;
        private final File sourceFolder;
        private LaraWeaverState state;

        private Session(DataStore callerOptions, File sourceFolder) {
            this.callerOptions = callerOptions;
            this.sourceFolder = sourceFolder;
        }

        @Override
        public void close() {
            try (var ignored = state) {
                dispose();
            } finally {
                setEventTrigger(null);
                dataStore = callerOptions;
                if (sourceFolder != null) {
                    SpecsIo.deleteTempDirectory(sourceFolder);
                }
            }
        }
    }

    @Override
    public boolean run(DataStore options) {
        return start(options, copyOptions(options), null);
    }

    /**
     * Overload that writes the given sources to a temporary folder owned by the session, to ease integration with
     * JS. Only the file name of each entry is used.
     */
    public boolean run(String[] filenames, String[] codes, DataStore options) {
        if (filenames.length != codes.length) {
            throw new RuntimeException("Expected length of filenames and codes to be the same: " + filenames.length
                    + " vs " + codes.length);
        }

        end();

        var sourceFolder = SpecsIo.newRandomFolder();
        var files = new ArrayList<File>();
        try {
            for (int i = 0; i < filenames.length; i++) {
                var file = new File(sourceFolder, sourceFilename(filenames[i], i));
                SpecsIo.write(file, codes[i]);
                files.add(file);
            }
        } catch (RuntimeException | Error failure) {
            SpecsIo.deleteTempDirectory(sourceFolder);
            throw failure;
        }

        var runOptions = copyOptions(options);
        runOptions.set(LaraiKeys.WORKSPACE_FOLDER, FileList.newInstance(files));
        return start(options, runOptions, sourceFolder);
    }

    private static String sourceFilename(String filename, int index) {
        var name = filename == null ? null : Path.of(filename.replace('\\', '/')).getFileName();
        if (name == null || name.toString().isBlank() || name.toString().equals(".")
                || name.toString().equals("..")) {
            throw new RuntimeException("Expected a non-empty source filename at index " + index);
        }
        return name.toString();
    }

    /** Shallow copy that keeps every value, including keys outside the store definition. */
    private static DataStore copyOptions(DataStore options) {
        var copy = options.getStoreDefinitionTry()
                .map(definition -> DataStore.newInstance(definition, options.isClosed()))
                .orElseGet(() -> DataStore.newInstance(options.getName()));
        return copy.addAll(options);
    }

    private boolean start(DataStore callerOptions, DataStore runOptions, File sourceFolder) {
        end();

        var newSession = new Session(callerOptions, sourceFolder);
        session = newSession;
        try {
            List<File> sources = runOptions.get(LaraiKeys.WORKSPACE_FOLDER).getFiles();
            File outputDir = runOptions.get(LaraiKeys.OUTPUT_FOLDER);

            newSession.state = new LaraWeaverState(runOptions);
            setData(runOptions);

            var eventTrigger = new EventTrigger();
            eventTrigger.registerReceivers(getGears());
            setEventTrigger(eventTrigger);

            return begin(sources, outputDir, runOptions);
        } catch (RuntimeException | Error failure) {
            session = null;
            try {
                newSession.close();
            } catch (RuntimeException | Error cleanupFailure) {
                failure.addSuppressed(cleanupFailure);
            }
            throw failure;
        }
    }

    /**
     * Finishes the active session with {@link #close()} and releases its resources. Does nothing when no session is
     * active.
     */
    public boolean end() {
        var activeSession = session;
        if (activeSession == null) {
            return true;
        }

        session = null;
        try (activeSession) {
            return close();
        }
    }

    /**
     * Releases resources acquired by the session. Called once per session, after {@link #close()} on a normal end
     * and directly when {@link #begin(List, File, DataStore)} fails.
     */
    protected void dispose() {
    }

    @Override
    public Optional<DataStore> getData() {
        return Optional.ofNullable(dataStore);
    }

    public LaraWeaverEngine setData(DataStore dataStore) {
        this.dataStore = dataStore;
        return this;
    }

    public Optional<LaraWeaverState> getLaraWeaverStateTry() {
        return Optional.ofNullable(session).map(active -> active.state);
    }

    public LaraWeaverState getLaraWeaverState() {
        return getLaraWeaverStateTry().orElseThrow(() -> new RuntimeException("No LARA weaver state defined"));
    }

    /**
     * This method will be called at the end of method run()
     *
     * @param sources   the file/directory with the source code
     * @param outputDir output directory for the generated file(s)
     * @param dataStore the dataStore containing the options for the weaver
     * @return true if executed without errors
     */
    protected abstract boolean begin(List<File> sources, File outputDir, DataStore dataStore);

    /**
     * Finishes a session that started successfully, e.g. by validating and writing the woven code.
     * {@link #dispose()} runs afterwards even if this method fails.
     *
     * @return if close was successful
     */
    protected abstract boolean close();

    public Class<?> getClass(String name) {
        try {
            return getLaraWeaverState().getClassLoader().loadClass(name);
            // return classLoader.loadClass(name);
        } catch (ClassNotFoundException e) {
            throw new RuntimeException("Could not find class", e);
        }
    }

}
