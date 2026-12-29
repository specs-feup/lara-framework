package org.lara.weavergen2.pipeline;

import java.util.ArrayList;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import org.lara.weavergen2.api.WeaverGenerationRequest;
import org.lara.weavergen2.model.GenerationProfile;
import org.lara.weavergen2.model.JoinPointMember;
import org.lara.weavergen2.model.SpecModelMerger;
import org.lara.weavergen2.model.WrapperSignature;

public final class SpecResolver {

    public GenerationBuildContext resolve(WeaverGenerationRequest request) {
        var weaverModel = request.weaverSpec().build();

        if (request.baseSpec().isEmpty()) {
            var config = new GenerationProfile(
                    weaverModel.getPrefix(),
                    weaverModel.getBasePackage(),
                    request.nodeType(),
                    true,
                    false,
                    Set.of(),
                    Set.of(),
                    request.projectRoot().orElse(null));
            return new GenerationBuildContext(weaverModel, weaverModel, java.util.List.of(), config);
        }

        var baseModel = request.baseSpec().orElseThrow().buildRaw();
        var baseMembers = Stream.concat(
                baseModel.getGlobal().getOwnAttributes().stream().map(JoinPointMember::attribute),
                baseModel.getGlobal().getOwnActions().stream().map(JoinPointMember::action))
                .toList();
        var baseMemberSignatures = baseMembers.stream()
                .map(JoinPointMember::signature)
                .collect(Collectors.toSet());
        // The class generated from the base specification declares these wrappers as final
        var finalWrapperSignatures = baseMembers.stream()
                .map(member -> new WrapperSignature(member.wrapperName(), member.parameters().size()))
                .collect(Collectors.toSet());

        var mergedModel = SpecModelMerger.merge(baseModel, weaverModel);

        var config = new GenerationProfile(
                weaverModel.getPrefix(),
                weaverModel.getBasePackage(),
                request.nodeType(),
                true,
                true,
                baseMemberSignatures,
                finalWrapperSignatures,
                request.projectRoot().orElse(null));

        return new GenerationBuildContext(
                weaverModel,
                mergedModel,
                new ArrayList<>(baseModel.getEnumDefs().keySet()),
                config);
    }
}
