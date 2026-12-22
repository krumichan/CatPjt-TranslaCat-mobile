const fs = require('node:fs/promises');
const path = require('node:path');
const { build } = require('@expo/plist').default;
const { createRunOncePlugin, withEntitlementsPlist, withInfoPlist, withXcodeProject } = require('expo/config-plugins');

const NAME = 'CameraTranslationShare';
const GROUP_INFO_KEY = 'TranslaCatCameraShareGroup';
const OWNER_INFO_KEY = 'TranslaCatCameraShareOwner';
const GROUP_ENTITLEMENT = 'com.apple.security.application-groups';
const SOURCES = ['ShareViewController.swift', 'CameraShareFiles.swift'];
const EXTENSION_TYPE = 'com.apple.product-type.app-extension';

/** 단일 공유 이미지만 받는 확장과 두 대상이 공유하는 App Group plist를 생성한다. */
async function writeShareFiles(request, group, bundleIdentifier) {
  const target = path.join(request.platformProjectRoot, NAME);
  await fs.mkdir(target, { recursive: true });
  if (!(await fs.lstat(target)).isDirectory()) {
    throw new Error('Camera image sharing requires a regular generated target directory.');
  }

  // CocoaPods App 타깃과 별도인 확장에는 필요한 Swift 파일만 포함한다.
  const sourceFiles = [
    path.join(request.projectRoot, 'plugins', 'camera-image-share', SOURCES[0]),
    path.join(request.projectRoot, 'modules', 'camera-image', 'ios', SOURCES[1]),
  ];
  await Promise.all(sourceFiles.map((file, index) => fs.copyFile(file, path.join(target, SOURCES[index]))));

  // 확장은 앱을 직접 열지 않고 사용자에게 수신만 확인하므로 URL 실행 권한이 필요 없다.
  const info = {
    CFBundleDisplayName: 'TranslaCat',
    CFBundleDevelopmentRegion: '$(DEVELOPMENT_LANGUAGE)',
    CFBundleExecutable: '$(EXECUTABLE_NAME)',
    CFBundleIdentifier: '$(PRODUCT_BUNDLE_IDENTIFIER)',
    CFBundleInfoDictionaryVersion: '6.0',
    CFBundleName: '$(PRODUCT_NAME)',
    CFBundlePackageType: 'XPC!',
    CFBundleShortVersionString: '$(MARKETING_VERSION)',
    CFBundleVersion: '$(CURRENT_PROJECT_VERSION)',
    [GROUP_INFO_KEY]: group,
    [OWNER_INFO_KEY]: bundleIdentifier,
    NSExtension: {
      NSExtensionAttributes: { NSExtensionActivationRule: { NSExtensionActivationSupportsImageWithMaxCount: 1 } },
      NSExtensionPointIdentifier: 'com.apple.share-services',
      NSExtensionPrincipalClass: '$(PRODUCT_MODULE_NAME).ShareViewController',
    },
  };
  await Promise.all([
    fs.writeFile(path.join(target, 'Info.plist'), build(info), 'utf8'),
    fs.writeFile(path.join(target, NAME + '.entitlements'), build({ [GROUP_ENTITLEMENT]: [group] }), 'utf8'),
  ]);
}

/** Xcode의 따옴표 포함 저장값을 비교 가능한 이름으로 바꾼다. */
function unquote(value) {
  return typeof value === 'string' ? value.replace(/^"|"$/g, '') : '';
}

/** 앱의 버전과 배포 버전을 별도 확장 빌드 구성에도 적용한다. */
function configureTarget(project, target, host, bundleIdentifier, fallbackVersion) {
  const lists = project.pbxXCConfigurationList();
  const configs = project.pbxXCBuildConfigurationSection();
  const hostByName = new Map(lists[host.buildConfigurationList].buildConfigurations.map(ref => {
    const config = configs[ref.value];
    return [unquote(config.name), config.buildSettings];
  }));

  // 다른 대상이나 서명 계정을 선택하지 않는다. 이 확장의 구성 키만 갱신한다.
  for (const ref of lists[target.buildConfigurationList].buildConfigurations) {
    const config = configs[ref.value];
    const source = hostByName.get(unquote(config.name)) ?? {};
    Object.assign(config.buildSettings, {
      APPLICATION_EXTENSION_API_ONLY: 'YES',
      CODE_SIGN_ENTITLEMENTS: '"' + NAME + '/' + NAME + '.entitlements"',
      CURRENT_PROJECT_VERSION: source.CURRENT_PROJECT_VERSION || '1',
      INFOPLIST_FILE: '"' + NAME + '/Info.plist"',
      IPHONEOS_DEPLOYMENT_TARGET: source.IPHONEOS_DEPLOYMENT_TARGET || '16.4',
      MARKETING_VERSION: source.MARKETING_VERSION || fallbackVersion,
      PRODUCT_BUNDLE_IDENTIFIER: '"' + bundleIdentifier + '"',
      SWIFT_VERSION: '5.0',
      TARGETED_DEVICE_FAMILY: source.TARGETED_DEVICE_FAMILY || '1',
    });
  }
}

/** CNG 앱 대상에 확장 하나를 추가하고 실제 임베드와 소스 등록이 보이는지 확인한다. */
function addShareTarget(project, bundleIdentifier, version) {
  const native = project.pbxNativeTargetSection();
  const candidates = Object.values(native).filter(target => unquote(target?.name) === NAME);
  const host = project.getFirstTarget()?.firstTarget;
  if (unquote(host?.productType) !== 'com.apple.product-type.application' || candidates.length > 1) {
    throw new Error('Camera image share requires a single generated host application and a unique share target.');
  }
  if (candidates.length === 1) {
    const target = candidates[0];
    const nativeList = project.pbxXCConfigurationList()[target.buildConfigurationList];
    const configurations = project.pbxXCBuildConfigurationSection();
    if (unquote(target.productType) !== EXTENSION_TYPE
      || !nativeList?.buildConfigurations.every(ref => {
        return unquote(configurations[ref.value]?.buildSettings?.INFOPLIST_FILE) === NAME + '/Info.plist';
      })) {
      throw new Error('Camera image share target name is already in use.');
    }
    configureTarget(project, target, host, bundleIdentifier, version);
    return;
  }

  // xcode의 addTarget이 공유 확장을 현재 앱의 PlugIns 단계에 연결할 수 있는 구성을 확인한다.
  const objects = project.hash.project.objects;
  const priorCopyPhases = objects.PBXCopyFilesBuildPhase ?? {};
  if (Object.values(priorCopyPhases).some(phase => unquote(phase?.name) === 'Copy Files')) {
    throw new Error('Camera image share requires a fresh iOS prebuild without a conflicting Copy Files phase.');
  }
  objects.PBXContainerItemProxy ??= {};
  objects.PBXTargetDependency ??= {};
  const target = project.addTarget(NAME, 'app_extension', NAME, bundleIdentifier);
  const copyPhase = host.buildPhases.map(ref => objects.PBXCopyFilesBuildPhase?.[ref.value])
    .find(phase => Number(phase?.dstSubfolderSpec) === 13
      && phase.files.some(ref => objects.PBXBuildFile[ref.value]?.fileRef === target.pbxNativeTarget.productReference));
  if (!copyPhase) throw new Error('Camera image share was not embedded in the generated iOS application.');

  // 그룹의 경로는 ios 루트 기준이다. 소스는 이 확장의 Sources에만 들어간다.
  const group = project.addPbxGroup([], NAME, NAME);
  const { firstProject } = project.getFirstProject();
  project.getPBXGroupByKey(firstProject.mainGroup).children.push({ value: group.uuid, comment: NAME });
  project.addBuildPhase([], 'PBXSourcesBuildPhase', 'Sources', target.uuid);
  project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);
  project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid);
  for (const source of SOURCES) {
    if (!project.addSourceFile(source, { target: target.uuid }, group.uuid)) {
      throw new Error('Unable to register camera image share source: ' + source);
    }
  }
  configureTarget(project, target.pbxNativeTarget, host, bundleIdentifier, version);
}

/** 지정한 앱 변형에서만 App Group과 Share Extension을 선언한다. */
function withCameraImageShare(config, { appGroup } = {}) {
  const bundleIdentifier = config.ios?.bundleIdentifier;
  if (!bundleIdentifier || typeof appGroup !== 'string' || !/^group\.[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(appGroup)) {
    throw new Error('Camera image share requires a valid iOS bundle identifier and explicitly chosen App Group.');
  }
  const extensionId = bundleIdentifier + '.camera-share';
  const version = config.version ?? '1.0.0';
  config.extra ??= {};
  config.extra.eas ??= {};
  config.extra.eas.build ??= {};
  config.extra.eas.build.experimental ??= {};
  config.extra.eas.build.experimental.ios ??= {};
  const ios = config.extra.eas.build.experimental.ios;
  ios.appExtensions = [
    ...(ios.appExtensions ?? []).filter(extension => extension.targetName !== NAME),
    { targetName: NAME, bundleIdentifier: extensionId, entitlements: { [GROUP_ENTITLEMENT]: [appGroup] } },
  ];

  // 호스트의 별도 기능에 사용되는 entitlement와 Info.plist 값을 보존한다.
  config = withEntitlementsPlist(config, mod => {
    const existing = mod.modResults[GROUP_ENTITLEMENT] ?? [];
    if (!Array.isArray(existing)) throw new Error('The existing iOS App Group entitlement must be an array.');
    mod.modResults[GROUP_ENTITLEMENT] = [...new Set([...existing, appGroup])];
    return mod;
  });
  config = withInfoPlist(config, mod => {
    mod.modResults[GROUP_INFO_KEY] = appGroup;
    mod.modResults[OWNER_INFO_KEY] = bundleIdentifier;
    return mod;
  });
  return withXcodeProject(config, async mod => {
    addShareTarget(mod.modResults, extensionId, version);
    if (!mod.modRequest.introspect) await writeShareFiles(mod.modRequest, appGroup, bundleIdentifier);
    return mod;
  });
}

module.exports = createRunOncePlugin(withCameraImageShare, 'translacat-camera-image-share', '0.1.0');
