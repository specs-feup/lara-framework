package org.lara.weavergen2.fixtures.specs.base;

import org.lara.langspec2.dsl.WeaverSpec;

/**
 * The base join point specification shared across all weavers.
 * <p>
 * Defines the attributes and actions that every join point in every weaver must have
 * (e.g., code, line, parent, children, insertBefore, replaceWith, etc.).
 * <p>
 * When WeaverGen2 runs for a weaver, it merges this base spec with the weaver-specific spec
 * to produce the complete model. {@code JoinPoint2} hand-implements these as the base class.
 */
public class BaseSpec extends WeaverSpec {

    @Override
    public void define() {
        packageName("org.lara.interpreter.weaver.interf");

        enumDef("InsertPosition")
                .value("before")
                .value("after")
                .value("replace")
                .end();

        global("LaraJoinPoint")
            .attribute("node", OBJECT, "The underlying AST node represented by this join point")
            .attribute("dump", INT, "String with a dump of the join point hierarchy")
            .attribute("joinPointType", STRING, "The type name of this join point")
            .attribute("self", THIS, "A reference to this join point")
            .attribute("children", array(jpRef("LaraJoinPoint")), "The children of this join point, ignoring null nodes")
            .attribute("descendants", array(STRING), "All descendants of this join point")
            .attribute("scopeNodes", array(jpRef("LaraJoinPoint")), "The scope nodes of this join point")
            .attribute("parent", jpRef("LaraJoinPoint"), "Returns the parent node in the AST, or undefined if it is the root node")
            .attribute("root", jpRef("LaraJoinPoint"), "The root of the tree")
            .attribute("code", STRING, "String with the code represented by this node")
            .attribute("line", INTEGER, "The starting line of the current node in the original code")
            .attribute("column", INTEGER, "The starting column of the current node in the original code")
            .attribute("toString")
                .returns(STRING)
            .attribute("equals")
                .param("jp", jpRef("LaraJoinPoint"))
                .returns(BOOLEAN)
            .attribute("compareNodes")
                .tooltip("Compares this join point with another join point for identity (i.e., whether they represent the same AST node)")
                .param("aJoinPoint", jpRef("LaraJoinPoint"))
                .returns(BOOLEAN)
            .attribute("same")
                .tooltip("Compares this join point with another join point for identity (i.e., whether they represent the same AST node)")
                .param("other", jpRef("LaraJoinPoint"))
                .returns(BOOLEAN)
            .attribute("instanceOf")
                .param("joinpointClassname", STRING)
                .returns(BOOLEAN)
            .attribute("instanceOf")
                .param("joinpointClassnames", array(STRING))
                .returns(BOOLEAN)

            // Actions available on all join points
            .action("insert")
                .param("position", enumRef("InsertPosition"))
                .param("code", STRING)
                .returns(array(jpRef("LaraJoinPoint")))
            .action("insert")
                .param("position", enumRef("InsertPosition"))
                .param("joinpoint", jpRef("LaraJoinPoint"))
                .returns(array(jpRef("LaraJoinPoint")))
            .action("insert")
                .param("position", array(enumRef("InsertPosition")))
                .param("code", array(STRING))
                .returns(array(THIS))
            .action("insert")
                .param("position", array(enumRef("InsertPosition")))
                .param("joinpoint", array(jpRef("LaraJoinPoint")))
                .returns(array(THIS));
    }
}
