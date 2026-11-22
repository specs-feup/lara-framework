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

public abstract class LaraWeaverEngine extends WeaverEngine {
    private LaraWeaverState state;
    protected DataStore dataStore;
    private boolean running;
    private SourceWorkspace temporaryWorkspace;

    private record SourceWorkspace(DataStore store, File folder, FileList files, FileList previousFiles)
            implements AutoCloseable {
        @Override
        public void close() {
            try {
                if (store.get(LaraiKeys.WORKSPACE_FOLDER.getName()) == files) {
                    if (previousFiles == null) {
                        store.remove(LaraiKeys.WORKSPACE_FOLDER);
                    } else {
                        store.set(LaraiKeys.WORKSPACE_FOLDER, previousFiles);
                    }
                }
            } finally {
                SpecsIo.deleteTempDirectory(folder);
            }
        }
    }

    public LaraWeaverEngine() {
        state = null;
        dataStore = null;
        running = false;
    }

    @Override
    public synchronized boolean run(DataStore dataStore) {
        // FIXME: This should not be necessary, as run/begin() already receives the sources list. We have 2 sources of truth.
        List<File> sources = dataStore.get(LaraiKeys.WORKSPACE_FOLDER).getFiles();
        File outputDir = dataStore.get(LaraiKeys.OUTPUT_FOLDER);

        return run(sources, outputDir, dataStore);
    }

    /**
     * Overload that creates temporary files, to ease integration with JS.
     *
     */
    public synchronized boolean run(String[] filenames, String[] codes, DataStore dataStore) {

        if (filenames.length != codes.length) {
            throw new RuntimeException("Expected length of filenames and codes to be the same: " + filenames.length
                    + " vs " + codes.length);
        }

        // Create files in temporary folder
        var files = new ArrayList<File>();
        var tempFolder = SpecsIo.newRandomFolder();
        SourceWorkspace workspace = null;
        try {
            for (int i = 0; i < filenames.length; i++) {
                var sourceFilename = filenames[i];
                var filename = sourceFilename == null
                        ? null
                        : Path.of(sourceFilename.replace('\\', '/')).getFileName();
                if (filename == null || filename.toString().isBlank()
                        || filename.toString().equals(".") || filename.toString().equals("..")) {
                    throw new RuntimeException("Expected a non-empty source filename at index " + i);
                }

                var tempFile = new File(tempFolder, filename.toString());
                SpecsIo.write(tempFile, codes[i]);
                files.add(tempFile);
            }

            if (running) {
                end();
            }

            var sourceFiles = FileList.newInstance(files);
            var previousFiles = dataStore.hasValue(LaraiKeys.WORKSPACE_FOLDER)
                    ? (FileList) dataStore.get(LaraiKeys.WORKSPACE_FOLDER.getName())
                    : null;
            workspace = new SourceWorkspace(dataStore, tempFolder, sourceFiles, previousFiles);
            dataStore.set(LaraiKeys.WORKSPACE_FOLDER, sourceFiles);
            boolean result = run(dataStore);
            temporaryWorkspace = workspace;
            return result;
        } catch (RuntimeException | Error failure) {
            try {
                if (workspace == null) {
                    SpecsIo.deleteTempDirectory(tempFolder);
                } else {
                    workspace.close();
                }
            } catch (RuntimeException | Error cleanupError) {
                failure.addSuppressed(cleanupError);
            }
            throw failure;
        }
    }

    private boolean run(List<File> sources, File outputDir, DataStore dataStore) {
        // Initialize state
        if (running) {
            end(); // Close previous state
        }
        state = new LaraWeaverState(dataStore);
        setData(dataStore);

        try {
            var eventTrigger = new EventTrigger();
            eventTrigger.registerReceivers(getGears());
            setEventTrigger(eventTrigger);

            var result = begin(sources, outputDir, dataStore);
            running = true;
            return result;
        } catch (RuntimeException | Error failure) {
            try {
                state.close();
            } catch (RuntimeException | Error cleanupError) {
                failure.addSuppressed(cleanupError);
            } finally {
                state = null;
                setEventTrigger(null);
            }

            try {
                onBeginFailure();
            } catch (RuntimeException | Error cleanupError) {
                failure.addSuppressed(cleanupError);
            }
            throw failure;
        }
    }

    /** Discards subclass-owned resources after failed initialization. */
    protected void onBeginFailure() {
    }

    /**
     * Closes the weaver and ends execution.
     */
    public synchronized boolean end() {
        if (!running && state == null && temporaryWorkspace == null) {
            return true;
        }

        try (var workspace = temporaryWorkspace) {
            if (state != null) {
                state.close();
            }

            return close();
        } finally {
            state = null;
            running = false;
            temporaryWorkspace = null;
            setEventTrigger(null);
        }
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
        return Optional.ofNullable(state);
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
     * Closes the weaver and specifies the output directory location if the weaver generates new file(s)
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
