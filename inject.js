Java.perform(() => {
    const System = Java.use('java.lang.System');
    const nativeBridgeLibraryName = System.getProperty("ro.dalvik.vm.native.bridge", "libhoudini.so");
    const apiLevel = Java.use('android.os.Build$VERSION').SDK_INT.value;
    const gameDataDir = Java.use('android.app.ActivityThread').currentActivityThread().getApplication().getApplicationContext().getFilesDir().getAbsolutePath();
    const soPath = gameDataDir + "/arm64-v8a.so";

    console.log("[NativeBridgeLoad] Waiting for houdini initialization...");

    let module = Process.findModuleByName(nativeBridgeLibraryName);
    if (!module) {
        const timeout = setTimeout(() => {
            console.warn(`Module '${nativeBridgeLibraryName}' not loaded after 10s`);
        }, 10000);

        const moduleObserver = Process.attachModuleObserver({
            onAdded(mod) {
                if (mod.name === nativeBridgeLibraryName) {
                    clearTimeout(timeout);
                    moduleObserver.detach();
                    hook();
                }
            }
        });
    } else {
        hook()
    }

    function hook() {
        try {
            const jniGetCreatedJavaVMsAddr = Module.findExportByName("libart.so", "JNI_GetCreatedJavaVMs");
            const vmsBuf = Memory.alloc(4);
            const numVms = Memory.alloc(4);
            const getCreatedJavaVMs = new NativeFunction(
                jniGetCreatedJavaVMsAddr,
                'int',
                ['pointer', 'int', 'pointer']
            );
            const status = getCreatedJavaVMs(vmsBuf, 1, numVms);
            const vms = vmsBuf.readPointer();

            const callbacks = Module.findExportByName(nativeBridgeLibraryName, "NativeBridgeItf");
            const loadLibraryAddr = callbacks.add(0x10).readPointer();
            const loadLibraryExtAddr = callbacks.add(0x70).readPointer();
            const getTrampolineAddr = callbacks.add(0x18).readPointer();

            console.log("[NativeBridgeLoad] loadLibrary:", loadLibraryAddr);
            console.log("[NativeBridgeLoad] loadLibraryExt:", loadLibraryExtAddr);
            console.log("[NativeBridgeLoad] getTrampoline:", getTrampolineAddr);

            let armHandle;
            const pathPtr = Memory.allocUtf8String(soPath);
            if (apiLevel >= 26) {
                const loadLibraryExtFunc = new NativeFunction(loadLibraryExtAddr, 'pointer', ['pointer', 'int', 'pointer']);
                armHandle = loadLibraryExtFunc(pathPtr, 0x00000002, ptr(3)); // RTLD_NOW
            } else {
                const loadLibraryFunc = new NativeFunction(loadLibraryAddr, 'pointer', ['pointer', 'int']);
                armHandle = loadLibraryFunc(pathPtr, 0x00000002); // RTLD_NOW
            }

            console.log("[NativeBridgeLoad] ARM library loaded at:", armHandle);

            const getTrampolineFunc = new NativeFunction(getTrampolineAddr, 'pointer', ['pointer', 'pointer', 'pointer', 'int']);
            const jniOnloadFunc = getTrampolineFunc(armHandle, Memory.allocUtf8String("JNI_OnLoad"), ptr(0), 0);

            console.log("[NativeBridgeLoad] JNI_OnLoad function:", jniOnloadFunc);

            const jniOnloadCall = new NativeFunction(jniOnloadFunc, 'void', ['pointer', 'pointer']);
            jniOnloadCall(vms, Memory.allocUtf8String(gameDataDir));
            console.log("[NativeBridgeLoad] Successfully loaded and initialized ARM library");
            return true;

        } catch (e) {
            console.error("[NativeBridgeLoad] Exception occurred:", e.message);
            return false;
        }
    }

});