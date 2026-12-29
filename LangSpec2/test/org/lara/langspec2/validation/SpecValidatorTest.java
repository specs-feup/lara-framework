package org.lara.langspec2.validation;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.lara.langspec2.model.Action;
import org.lara.langspec2.model.Attribute;
import org.lara.langspec2.model.EnumDef;
import org.lara.langspec2.model.EnumValue;
import org.lara.langspec2.model.JpClass;
import org.lara.langspec2.model.Parameter;
import org.lara.langspec2.model.WeaverModel;
import org.lara.langspec2.types.JpDataType.ArrayType;
import org.lara.langspec2.types.JpDataType.DirectType;
import org.lara.langspec2.types.JpDataType.SelfType;

class SpecValidatorTest {

    private static WeaverModel newModel() {
        return new WeaverModel("Prefix", "example.pkg", new JpClass("global"));
    }

    @Test
    void duplicateDisplaysInEnumAreReported() {
        var model = newModel();
        model.addEnumDef(new EnumDef("Kind", List.of(
                new EnumValue("A"),
                new EnumValue("B"),
                new EnumValue("C", "A"))));

        var errors = SpecValidator.collectErrors(model);

        assertThat(errors).anyMatch(error -> error.contains("Duplicate display 'A' in enum 'Kind'"));
    }

    @Test
    void distinctDisplaysInEnumAreAccepted() {
        var model = newModel();
        model.addEnumDef(new EnumDef("Kind", List.of(
                new EnumValue("A"),
                new EnumValue("B"),
                new EnumValue("C", "c"))));

        var errors = SpecValidator.collectErrors(model);

        assertThat(errors).isEmpty();
    }

    @Test
    void selfTypeInParametersIsRejected() {
        var global = new JpClass("global");
        global.addAttribute(new Attribute("direct", new DirectType("boolean"), List.of(new Parameter("jp", new SelfType()))));
        global.addAction(new Action("nested", new DirectType("void"),
                List.of(new Parameter("jps", new ArrayType(new SelfType())))));

        var errors = SpecValidator.collectErrors(new WeaverModel("Prefix", "example.pkg", global));

        assertThat(errors).containsExactly(
                "SelfType ('this') not allowed in parameter 'jp' of attribute 'direct' of 'global'",
                "SelfType ('this') not allowed in parameter 'jps' of action 'nested' of 'global'");
    }

    @Test
    void selfTypeInReturnTypesIsAccepted() {
        var global = new JpClass("global");
        global.addAttribute(new Attribute("self", new SelfType()));
        global.addAction(new Action("copies", new ArrayType(new SelfType())));

        assertThat(SpecValidator.collectErrors(new WeaverModel("Prefix", "example.pkg", global))).isEmpty();
    }
}
